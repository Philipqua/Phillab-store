import { refreshAccessToken, signSha256 } from "./_ali.js";

function reply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" }
  });
}

function imageUrls(value) {
  if (Array.isArray(value)) return value.flatMap(imageUrls);
  if (value && typeof value === "object") {
    return imageUrls(value.string || value.url || value.image_url || value.imageUrl || []);
  }
  if (typeof value !== "string") return [];
  return value.split(/[;,\n]/).map((entry) => entry.trim()).filter(Boolean).flatMap((entry) => {
    try {
      const url = new URL(entry, "https://www.aliexpress.com");
      return ["http:", "https:"].includes(url.protocol) ? [url.href] : [];
    } catch {
      return [];
    }
  });
}

function descriptionText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?>|<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const point = Number(code);
      return point <= 0x10ffff ? String.fromCodePoint(point) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const point = parseInt(code, 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : "";
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, 12000);
}

function descriptionImages(value) {
  if (typeof value !== "string") return [];
  return [...value.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)]
    .flatMap((match) => imageUrls(match[1]));
}

function getResult(data) {
  return data?.aliexpress_ds_product_get_response?.result || data?.result || null;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const productId = url.searchParams.get("id")?.trim();
  if (!productId || !/^\d{1,30}$/.test(productId)) {
    return reply({ error: "A valid product ID is required." }, 400);
  }

  const appKey = (env.ALI_APP_KEY || "").trim();
  const appSecret = (env.ALI_APP_SECRET || "").trim();
  if (!appKey || !appSecret) {
    return reply({ error: "AliExpress product details are not configured." }, 500);
  }

  const rawToken = env.ALI_TOKENS ? await env.ALI_TOKENS.get("token_data") : null;
  const tokenData = rawToken ? JSON.parse(rawToken) : {};
  let accessToken = (tokenData.access_token || "").trim();
  if (!accessToken) return reply({ error: "AliExpress access is unavailable." }, 503);

  const fetchDetails = async (token) => {
    const params = {
      app_key: appKey,
      method: "aliexpress.ds.product.get",
      product_id: productId,
      access_token: token,
      session: token,
      ship_to_country: "GH",
      sign_method: "sha256",
      target_currency: "USD",
      target_language: "EN",
      timestamp: Date.now().toString()
    };
    params.sign = await signSha256(params, appSecret);
    const response = await fetch("https://api-sg.aliexpress.com/sync", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: new URLSearchParams(params)
    });
    return response.json();
  };

  let data = await fetchDetails(accessToken);
  if (data?.error_response && tokenData.refresh_token) {
    const refreshed = await refreshAccessToken(appKey, appSecret, tokenData.refresh_token, env.ALI_TOKENS);
    if (refreshed.access_token) {
      accessToken = refreshed.access_token;
      data = await fetchDetails(accessToken);
    }
  }

  if (data?.error_response) {
    const error = data.error_response;
    return reply({ error: `Unable to load product details: ${error.msg || error.sub_msg || error.code || "AliExpress API error"}` }, 502);
  }

  const result = getResult(data);
  if (!result) return reply({ error: "AliExpress returned no product details." }, 502);

  const base = result.ae_item_base_info_dto || result;
  const multimedia = result.ae_multimedia_info_dto || {};
  const rawDescription =
    base.detail || base.product_description || base.description ||
    result.product_description || result.description || "";
  const description = descriptionText(
    rawDescription
  );
  const images = [...new Set([
    ...imageUrls(multimedia.image_urls),
    ...imageUrls(multimedia.image_url),
    ...imageUrls(base.product_main_image_url),
    ...imageUrls(base.product_small_image_urls),
    ...imageUrls(result.product_small_image_urls),
    ...imageUrls(result.product_small_image_url),
    ...imageUrls(result.image_urls),
    ...descriptionImages(rawDescription)
  ])].slice(0, 30);

  return reply({ id: productId, description, images });
}
