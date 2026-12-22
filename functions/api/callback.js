async function sign(path, params, secret) {
  const base = path + Object.keys(params).sort()
    .map(k => k + params[k]).join("");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(base));
  return [...new Uint8Array(sig)]
    .map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export async function onRequestGet({ request, env }) {
  const code = new URL(request.url).searchParams.get("code");
  if (!code) return new Response("Missing code", { status: 400 });

  // Stops a stranger's login from replacing your token
  if (await env.TOKENS.get("aliexpress"))
    return new Response("Already connected", { status: 403 });

  const path = "/auth/token/create";
  const params = {
    app_key: env.ALI_APP_KEY,
    code,
    sign_method: "sha256",
    timestamp: Date.now().toString()
  };
  params.sign = await sign(path, params, env.ALI_APP_SECRET);

  const res = await fetch("https://api-sg.aliexpress.com/rest" + path, {
    method: "POST",
    body: new URLSearchParams(params)
  });
  const data = await res.json();
  if (!data.access_token)
    return new Response("Token request failed: " + data.message, { status: 502 });

  await env.TOKENS.put("aliexpress", JSON.stringify(data));
  return new Response("Connected");
}
