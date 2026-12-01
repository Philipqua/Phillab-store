// functions/api/ali-callback.js

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");

  if (!code) {
    return new Response(
      JSON.stringify({ error: "No ?code= found. Start at /api/ali-auth first." }, null, 2),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const appKey = (env.ALI_APP_KEY || "").trim();
  const appSecret = (env.ALI_APP_SECRET || "").trim();

  if (!appKey || !appSecret) {
    return new Response(
      JSON.stringify({ error: "ALI_APP_KEY or ALI_APP_SECRET missing in Cloudflare Secrets" }, null, 2),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const apiPath = "/auth/token/create";
  const params = {
    app_key: appKey,
    code: code.trim(),
    sign_method: "sha256",
    timestamp: Date.now().toString()
  };

  // Sort keys by ASCII order, concatenate key+value, and prepend apiPath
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
  params.sign = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

  // Send parameters in the URL query string to /rest/auth/token/create
  const tokenUrl = `https://api-sg.aliexpress.com/rest${apiPath}?${new URLSearchParams(params).toString()}`;

  try {
    const tokenRes = await fetch(tokenUrl, { method: "GET" });
    const rawText = await tokenRes.text();
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { raw: rawText };
    }

    return new Response(
      JSON.stringify(
        {
          status: parsed.access_token ? "SUCCESS — Save tokens below to Cloudflare Secrets" : "FAILED",
          access_token: parsed.access_token || null,
          refresh_token: parsed.refresh_token || null,
          expires_in: parsed.expires_in || null,
          full_response: parsed
        },
        null,
        2
      ),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "Network error calling AliExpress", details: err.message }, null, 2),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
