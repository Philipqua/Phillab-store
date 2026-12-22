const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function sign(params, secret) {
  const base = Object.keys(params).sort().map((k) => `${k}${params[k]}`).join("");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(base));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export async function onRequestPost({ request, env }) {
  const rate = parseFloat(env.USD_GHS_RATE);
  if (!env.PAYSTACK_SECRET_KEY || !env.CHECKOUT_SECRET || !(rate > 0)) {
    return reply({ error: "Checkout is not configured yet" }, 500);
  }

  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid request" }, 400); }
  const { items, customer } = body || {};
  if (!Array.isArray(items) || !items.length || items.length > 30) {
    return reply({ error: "Your cart is empty or too large" }, 400);
  }
  if (!customer?.name || !customer?.email || !customer?.phone || !customer?.address) {
    return reply({ error: "Please fill in all fields" }, 400);
  }

  let totalUsd = 0;
  const lines = [];
  for (const item of items) {
    const { id, name, price, qty, exp, sig } = item || {};
    const expected = await sign({ exp, id: String(id), price, title: name }, env.CHECKOUT_SECRET);
    if (sig !== expected || Date.now() > exp) {
      return reply({ error: `Please remove "${name}" from your cart and add it again` }, 400);
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      return reply({ error: "Invalid quantity" }, 400);
    }
    totalUsd += price * qty;
    lines.push({ id: String(id), name, qty, price_usd: price });
  }

  const res = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      email: customer.email,
      amount: Math.round(totalUsd * rate * 100), // pesewas
      currency: "GHS",
      callback_url: new URL("/Phillab/phillab_storefront", request.url).href,
      metadata: { customer, items: lines, total_usd: totalUsd.toFixed(2) }
    })
  });
  const data = await res.json();
  if (!data.status) return reply({ error: data.message || "Paystack error" }, 502);
  return reply({ url: data.data.authorization_url });
}
