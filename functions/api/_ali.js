export async function signSha256(params, appSecret, apiPath = "") {
  const sortedKeys = Object.keys(params).sort();
  const signBase = apiPath + sortedKeys.map((key) => `${key}${params[key]}`).join("");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(signBase));
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export async function refreshAccessToken(appKey, appSecret, refreshToken, kvBinding) {
  const apiPath = "/auth/token/refresh";
  const params = {
    app_key: appKey,
    refresh_token: refreshToken,
    sign_method: "sha256",
    timestamp: Date.now().toString()
  };
  params.sign = await signSha256(params, appSecret, apiPath);

  const res = await fetch(`https://api-sg.aliexpress.com/rest${apiPath}?${new URLSearchParams(params)}`);
  const data = await res.json();
  if (data.access_token && kvBinding) {
    await kvBinding.put("token_data", JSON.stringify(data));
  }
  return data;
}
