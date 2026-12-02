// functions/api/ali-products.js

async function signSha256(params, appSecret) {
  const sortedKeys = Object.keys(params).sort();
  const signBase = sortedKeys.map((k) => `${k}${params[k]}`).join("");

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(signBase));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const keyword = url.searchParams.get("keyword") || "wireless earbuds";
  const feedName = url.searchParams.get("feed") || "";
  const country = url.searchParams.get("country") || "US";
  const pageNo = url.searchParams.get("page") || "1";

  const appKey = (env.ALI_APP_KEY || "").trim();
  const appSecret = (env.ALI_APP_SECRET || "").trim();

  const rawToken = env.ALI_TOKENS ? await env.ALI_TOKENS.get("token_data") : null;
  const tokenObj = rawToken ? JSON.parse(rawToken) : {};
  const accessToken = (tokenObj.access_token || "").trim();

  if (!accessToken) {
    return new Response(
      JSON.stringify({ error: "No token in KV. Visit https://phillab.store/api/ali-auth first." }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  let params = {
    app_key: appKey,
    session: accessToken,
    sign_method: "sha256",
    timestamp: Date.now().toString()
  };

  if (feedName) {
    // Valid feed names: ds-bestselling, ds-new-arrival, ds-promotion, ds-top-selection
    params = {
      ...params,
      method: "aliexpress.ds.recommend.feed.get",
      feed_name: feedName,
      target_currency: "USD",
      target_language: "EN",
      country: country,
      page_no: pageNo,
      page_size: "20"
    };
  } else {
    // Keyword search across AliExpress Dropshipping catalog
    params = {
      ...params,
      method: "aliexpress.ds.text.search",
      keyWord: keyword,
      local: "en_US",
      countryCode: country,
      currency: "USD",
      pageSize: "20",
      pageIndex: pageNo,
      sortBy: "volumeDesc"
    };
  }

  params.sign = await signSha256(params, appSecret);

  const res = await fetch("https://api-sg.aliexpress.com/sync", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams(params).toString()
  });

  const text = await res.text();
  return new Response(text, {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
}
