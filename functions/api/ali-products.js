// functions/api/ali-products.js

async function signSha256(params, appSecret, apiPath = "") {
  const sortedKeys = Object.keys(params).sort();
  const signBase = apiPath + sortedKeys.map((k) => `${k}${params[k]}`).join("");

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

async function refreshAccessToken(appKey, appSecret, refreshToken, kvBinding) {
  const apiPath = "/auth/token/refresh";
  const params = {
    app_key: appKey,
    refresh_token: refreshToken,
    sign_method: "sha256",
    timestamp: Date.now().toString()
  };
  params.sign = await signSha256(params, appSecret, apiPath);

  const res = await fetch(`https://api-sg.aliexpress.com/rest${apiPath}?${new URLSearchParams(params).toString()}`);
  const data = await res.json();
  if (data.access_token && kvBinding) {
    await kvBinding.put("token_data", JSON.stringify(data));
  }
  return data;
}

function asList(value) {
  if (Array.isArray(value)) return value.flatMap(asList);
  if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("[") || text.startsWith("{")) {
      try {
        return asList(JSON.parse(text));
      } catch {}
    }
    return text.split(/[;,\n]/).map((entry) => entry.trim().replace(/^["']|["']$/g, "")).filter(Boolean).flatMap((entry) => {
      try {
        const url = new URL(entry, "https://www.aliexpress.com");
        return ["https:", "http:"].includes(url.protocol) ? [url.href] : [];
      } catch {
        return [];
      }
    });
  }
  if (value && typeof value === "object") {
    if (value.string) return asList(value.string);
    const url = value.url || value.imageUrl || value.image_url;
    return typeof url === "string" ? asList(url) : [];
  }
  return [];
}

export async function onRequestGet({ request, env }) {
  if (!env.CHECKOUT_SECRET) {
    return new Response(JSON.stringify({ error: "Checkout is not configured yet" }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }

  const url = new URL(request.url);
  const keyword = url.searchParams.get("keyword") || "wireless earbuds";
  const country = url.searchParams.get("country") || "GH";
  const pageNo = url.searchParams.get("page") || "1";
  const markup = 1.45; // 45% retail margin, fixed so visitors cannot change it

  const appKey = (env.ALI_APP_KEY || "").trim();
  const appSecret = (env.ALI_APP_SECRET || "").trim();

  const rawToken = env.ALI_TOKENS ? await env.ALI_TOKENS.get("token_data") : null;
  const tokenObj = rawToken ? JSON.parse(rawToken) : {};
  let accessToken = (tokenObj.access_token || "").trim();

  if (!accessToken) {
    return new Response(
      JSON.stringify({ error: "No token in KV. Visit https://phillab.store/api/ali-auth first." }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  const runSearch = async (token) => {
    const params = {
      app_key: appKey,
      session: token,
      method: "aliexpress.ds.text.search",
      sign_method: "sha256",
      timestamp: Date.now().toString(),
      keyWord: keyword,
      local: "en_US",
      countryCode: country,
      currency: "USD",
      pageSize: "20",
      pageIndex: pageNo,
      sortBy: "volumeDesc"
    };
    params.sign = await signSha256(params, appSecret, "");

    const res = await fetch("https://api-sg.aliexpress.com/sync", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: new URLSearchParams(params).toString()
    });
    return res.json();
  };

  let data = await runSearch(accessToken);

  if (["InvalidSession", "IllegalAccessToken"].includes(data?.error_response?.code) && tokenObj.refresh_token) {
    const refreshed = await refreshAccessToken(appKey, appSecret, tokenObj.refresh_token, env.ALI_TOKENS);
    if (refreshed.access_token) {
      data = await runSearch(refreshed.access_token);
    }
  }

  if (data?.error_response) {
    const e = data.error_response;
    return new Response(
      JSON.stringify({ error: `AliExpress: ${e.code} - ${e.msg || e.sub_msg || ""}` }),
      { status: 502, headers: { "Content-Type": "application/json" } }
    );
  }

  const rawItems = data?.aliexpress_ds_text_search_response?.data?.products?.selection_search_product || [];

  const exp = Date.now() + 24 * 60 * 60 * 1000;
  const products = await Promise.all(rawItems.map(async (item) => {
    const costUsd = parseFloat(item.targetSalePrice || "0");
    const retailUsd = (costUsd * markup).toFixed(2);
    const price = parseFloat(retailUsd);
    const id = String(item.itemId);
    const title = item.title;
    const sig = await signSha256({ exp, id, price, title }, env.CHECKOUT_SECRET);
    const images = [...new Set([
      ...asList(item.itemMainPic),
      ...asList(item.productSmallImageUrls),
      ...asList(item.productSmallImageUrl),
      ...asList(item.imageUrls),
      ...asList(item.images)
    ])];
    return {
      exp,
      sig,
      id: item.itemId,
      title,
      image: images[0] || "",
      images,
      price_usd: price,
      original_price_usd: parseFloat(item.targetOriginalPrice || retailUsd),
      discount: item.discount || "",
      rating: item.score || "4.8",
      orders: item.orders || "100+",
      description: item.description || item.productDescription || item.productDesc || item.itemDescription || "",
      shipping: item.shippingInfo || item.shipping || item.shippingMethod || item.deliveryInfo || "",
      deliveryEstimate: item.deliveryTime || item.deliveryDays || item.estimatedDelivery || "",
      ali_url: item.itemUrl?.startsWith("//") ? `https:${item.itemUrl}` : item.itemUrl
    };
  }));

  return new Response(
    JSON.stringify(
      {
        keyword,
        country,
        total: data?.aliexpress_ds_text_search_response?.data?.totalCount || products.length,
        products
      },
      null,
      2
    ),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=600"
      }
    }
  );
}
