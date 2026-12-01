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

async function callSyncApi(appKey, appSecret, token, extraParams) {
  const params = {
    app_key: appKey,
    session: token,
    sign_method: "sha256",
    timestamp: Date.now().toString(),
    ...extraParams
  };
  params.sign = await signIopRequest(params, appSecret, "");

  const res = await fetch("https://api-sg.aliexpress.com/sync", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams(params).toString()
  });

  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw_error: text, http_status: res.status };
  }
}

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const keyword = url.searchParams.get("keyword") || "wireless earbuds";
    const country = url.searchParams.get("country") || "US";
    const pageNo = url.searchParams.get("page") || "1";

    const appKey = (env.ALI_APP_KEY || "").trim();
    const appSecret = (env.ALI_APP_SECRET || "").trim();

    if (!appKey || !appSecret) {
      return new Response(
        JSON.stringify({ error: "Missing ALI_APP_KEY or ALI_APP_SECRET in Cloudflare Secrets" }, null, 2),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const rawToken = env.ALI_TOKENS ? await env.ALI_TOKENS.get("token_data") : null;
    let tokenObj = rawToken ? JSON.parse(rawToken) : {};
    let accessToken = (tokenObj.access_token || "").trim();

    if (!accessToken) {
      return new Response(
        JSON.stringify({ error: "No token in KV — re-authorize at https://phillab.store/api/ali-auth" }, null, 2),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    // Attempt 1: Keyword search (aliexpress.ds.text.search)
    let data = await callSyncApi(appKey, appSecret, accessToken, {
      method: "aliexpress.ds.text.search",
      keyWord: keyword,
      local: "en_US",
      countryCode: country,
      currency: "USD",
      pageSize: "20",
      pageIndex: pageNo
    });

    // Auto-refresh token if expired
    if (data?.error_response?.code === "InvalidSession" && tokenObj.refresh_token) {
      const refreshed = await refreshAccessToken(appKey, appSecret, tokenObj.refresh_token, env.ALI_TOKENS);
      if (refreshed.access_token) {
        accessToken = refreshed.access_token;
        data = await callSyncApi(appKey, appSecret, accessToken, {
          method: "aliexpress.ds.text.search",
          keyWord: keyword,
          local: "en_US",
          countryCode: country,
          currency: "USD",
          pageSize: "20",
          pageIndex: pageNo
        });
      }
    }

    // Attempt 2: If text.search failed, fallback to DS_Best_Sellers feed
    if (data?.error_response) {
      const feedFallback = await callSyncApi(appKey, appSecret, accessToken, {
        method: "aliexpress.ds.recommend.feed.get",
        feed_name: "DS_Best_Sellers",
        target_currency: "USD",
        target_language: "EN",
        country: "US",
        page_no: pageNo,
        page_size: "20"
      });

      return new Response(
        JSON.stringify(
          {
            search_error: data.error_response,
            fallback_feed_result: feedFallback
          },
          null,
          2
        ),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify(data, null, 2), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ crash_error: err.message, stack: err.stack }, null, 2),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
