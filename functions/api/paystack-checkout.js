const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });

async function sign(params, secret) {
  const base = Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(base));
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export async function onRequestPost({ request, env }) {
  const missing = ["PAYSTACK_SECRET_KEY", "CHECKOUT_SECRET"]
    .filter((key) => typeof env[key] !== "string" || !env[key].trim());
  const rateValue = typeof env.USD_GHS_RATE === "string" ? env.USD_GHS_RATE.trim() : "";
  const rate = Number(rateValue);
  if (!rateValue || !Number.isFinite(rate) || rate <= 0) {
    missing.push("USD_GHS_RATE (must be a positive number)");
  }
  if (missing.length) {
    return reply({
      error: `Checkout configuration is missing or invalid: ${missing.join(", ")}. Set these in Cloudflare Pages > Settings > Variables and Secrets for the Production environment, then redeploy.`
    }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ error: "Invalid request" }, 400);
  }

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
    if (
      typeof id !== "string" && typeof id !== "number" ||
      typeof name !== "string" || !name ||
      typeof price !== "number" || !Number.isFinite(price) || price <= 0 ||
      !Number.isSafeInteger(exp) || typeof sig !== "string" ||
      Date.now() > exp
    ) {
      return reply({ error: "Invalid or expired cart item. Please add it again." }, 400);
    }

    const expected = await sign({ exp, id: String(id), price, title: name }, env.CHECKOUT_SECRET);
    if (sig !== expected) {
      return reply({ error: `Please remove "${name}" from your cart and add it again` }, 400);
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      return reply({ error: "Invalid quantity" }, 400);
    }
    totalUsd += price * qty;
    lines.push({ id: String(id), name, qty, price_usd: price });
  }

  const amount = Math.round(totalUsd * rate * 100);
  if (!Number.isSafeInteger(amount) || amount < 100) {
    return reply({ error: "Order total is too small to charge" }, 400);
  }

  const res = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      email: customer.email,
      amount,
      currency: "GHS",
      channels: ["card", "mobile_money"],
      callback_url: new URL("/checkout-success.html", request.url).href,
      metadata: { customer, items: lines, total_usd: totalUsd.toFixed(2) }
    })
  });
  const data = await res.json();
  if (!data.status) return reply({ error: data.message || "Paystack error" }, 502);
  return reply({ url: data.data.authorization_url });
}
