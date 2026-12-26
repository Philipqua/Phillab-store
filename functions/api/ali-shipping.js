// GET /api/ali-shipping?id=PRODUCT_ID&country=US&sku=SKU_ID (country and sku are optional)
const reply = (body, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json" } });

async function call(env, token, method, extra) {
  const params = {
    method, app_key: env.ALI_APP_KEY, session: token,
    sign_method: "sha256", timestamp: Date.now().toString(), ...extra
  };
  const base = Object.keys(params).sort().map((k) => k + params[k]).join("");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(env.ALI_APP_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(base));
  params.sign = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  const res = await fetch("https://api-sg.aliexpress.com/sync", { method: "POST", body: new URLSearchParams(params) });
  return res.json();
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const id = q.get("id");
  if (!/^\d+$/.test(id || "")) return reply({ error: "Add ?id=PRODUCT_ID" }, 400);

  const country = (q.get("country") || "GH").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return reply({ error: "Use a two-letter country code" }, 400);

  const saved = JSON.parse((await env.ALI_TOKENS.get("token_data")) || "null");
  if (!saved?.access_token) return reply({ error: "AliExpress is not connected" }, 500);

  const product = await call(env, saved.access_token, "aliexpress.ds.product.get", {
    product_id: id, ship_to_country: country, target_currency: "USD", target_language: "en"
  });
  const list = product?.aliexpress_ds_product_get_response?.result
    ?.ae_item_sku_info_dtos?.ae_item_sku_info_d_t_o;
  if (!list?.length) return reply({ step: "product", raw: product }); // 200 so Cloudflare does not hide the details

  const variants = list.map((s) => ({
    sku_id: String(s.sku_id),
    options: (s.ae_sku_property_dtos?.ae_sku_property_d_t_o || [])
      .map((p) => p.property_value_definition_name || p.sku_property_value),
    stock: s.sku_available_stock,
    cost: s.offer_sale_price || s.sku_price,
    currency: s.currency_code
  }));

  const sku = q.get("sku") || variants[0].sku_id;
  const shipping = await call(env, saved.access_token, "aliexpress.ds.freight.query", {
    queryDeliveryReq: JSON.stringify({
      quantity: 1, shipToCountry: country, productId: id, selectedSkuId: sku,
      language: "en_US", locale: "en_US", currency: "USD"
    })
  });

  return reply({ country, variants, shipping_for_sku: sku, shipping });
}
