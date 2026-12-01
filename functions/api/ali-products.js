// functions/api/ali-products.js

async function signIopRequest(params, appSecret, apiPath = "") {
  const sortedKeys = Object.keys(params).sort();
  const signBase = apiPath + sortedKeys.map((k) => `${k}${params[k]}`).join("");

  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(signBase));
  return Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

async function refreshAccessToken(appKey, appSecret, refreshToken, kvBinding) {
  const apiPath = "/auth/token/refresh";
  const params = {
    app_key: appKey,
    refresh_token: refreshToken,
    sign_method: "sha256",
    timestamp: Date.now().toString()
  };

  params.sign = await signIopRequest(params, appSecret, apiPath);
  const refreshUrl = `https://api-sg.aliexpress.com/rest${apiPath}?${new URLSearchParams(params).toString()}`;

  const res = await fetch(refreshUrl, { method: "GET" });
  const data = await res.json();

  if (data.access_token && kvBinding) {
    await kvBinding.put("token_data", JSON.stringify(data));
  }
  return data;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const feedName = url.searchParams.get("feed") || "ds-bestselling";
  const country = url.searchParams.get("country") || "GH";
  const pageNo = url.searchParams.get("page") || "1";

  const appKey = (env.ALI_APP_KEY || "").trim();
  const appSecret = (env.ALI_APP_SECRET || "").trim();

  if (!appKey || !appSecret) {
    return new Response(
      JSON.stringify({ error: "Missing ALI_APP_KEY or ALI_APP_SECRET in Cloudflare Secrets" }, null, 2),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  // 1. Read saved tokens from your ALI_TOKENS KV namespace
  const rawToken = env.ALI_TOKENS ? await env.ALI_TOKENS.get("token_data") : null;
  let tokenObj = rawToken ? JSON.parse(rawToken) : {};
  let accessToken = (tokenObj.access_token || "").trim();

  if (!accessToken) {
    return new Response(
      JSON.stringify({ error: "No token in KV yet — authorize once at https://phillab.store/api/ali-auth" }, null, 2),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  // Helper to call AliExpress /sync API
  const fetchFeed = async (token) => {
    const params = {
      app_key: appKey,
      session: token,
      method: "aliexpress.ds.recommend.feed.get",
      sign_method: "sha256",
      timestamp: Date.now().toString(),
      feed_name: feedName,
      target_currency: "USD",
      target_language: "EN",
      country: country,
      page_no: pageNo,
      page_size: "20"
    };

    // On /sync, apiPath is empty ("")
    params.sign = await signIopRequest(params, appSecret, "");

    const apiRes = await fetch("https://api-sg.aliexpress.com/sync", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: new URLSearchParams(params).toString()
    });

    return apiRes.json();
  };

  try {
    let data = await fetchFeed(accessToken);

    // 2. If access_token expired, automatically refresh it using refresh_token and retry
    if (data?.error_response?.code === "InvalidSession" && tokenObj.refresh_token) {
      const refreshed = await refreshAccessToken(appKey, appSecret, tokenObj.refresh_token, env.ALI_TOKENS);
      if (refreshed.access_token) {
        data = await fetchFeed(refreshed.access_token);
      }
    }

    return new Response(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=900"
      }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "AliExpress API request failed", details: err.message }, null, 2),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
