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

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const feedName = url.searchParams.get("feed") || "ds-bestselling";
  const country = url.searchParams.get("country") || "GH";
  const pageNo = url.searchParams.get("page") || "1";

  const appKey = (env.ALI_APP_KEY || "").trim();
  const appSecret = (env.ALI_APP_SECRET || "").trim();
  const accessToken = (env.ALI_ACCESS_TOKEN || "").trim();

  if (!appKey || !appSecret || !accessToken) {
    return new Response(
      JSON.stringify(
        {
          error: "Missing ALI_APP_KEY, ALI_APP_SECRET, or ALI_ACCESS_TOKEN in Cloudflare Secrets"
        },
        null,
        2
      ),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  // Business API parameters for /sync (NO apiPath prepended to signature)
  const params = {
    app_key: appKey,
    session: accessToken,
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

  // CRITICAL: On /sync, apiPath is empty ("") — only sorted key+value pairs are signed
  params.sign = await signIopRequest(params, appSecret, "");

  try {
    const apiRes = await fetch("https://api-sg.aliexpress.com/sync", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: new URLSearchParams(params).toString()
    });

    const data = await apiRes.json();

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
