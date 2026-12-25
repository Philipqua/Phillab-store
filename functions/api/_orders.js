export function reply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

export async function verifyPaystackTransaction(reference, secret) {
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${secret}` } }
  );
  const result = await response.json();
  if (!response.ok || !result.status || !result.data) {
    throw new Error(result.message || "Paystack verification failed");
  }
  return result.data;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function parseMetadata(value) {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" ? value : {};
}

function normalizeOrder(transaction) {
  const metadata = parseMetadata(transaction.metadata);
  const customer = metadata.customer || {};
  const items = metadata.items;
  const validItems = Array.isArray(items) && items.length > 0 && items.length <= 30 &&
    items.every((item) =>
      item &&
      typeof item.name === "string" && item.name.trim() &&
      Number.isSafeInteger(item.qty) && item.qty > 0 && item.qty <= 20 &&
      typeof item.price_usd === "number" && Number.isFinite(item.price_usd) && item.price_usd > 0
    );
  if (
    transaction.status !== "success" ||
    !transaction.reference ||
    !Number.isSafeInteger(transaction.amount) ||
    transaction.amount < 1 ||
    transaction.currency !== "GHS" ||
    !validItems ||
    typeof customer.name !== "string" || !customer.name.trim() ||
    typeof customer.email !== "string" || !customer.email.trim() ||
    typeof customer.phone !== "string" || !customer.phone.trim() ||
    typeof customer.address !== "string" || !customer.address.trim() ||
    (transaction.customer?.email && transaction.customer.email.toLowerCase() !== customer.email.toLowerCase())
  ) {
    throw new Error("Payment was confirmed, but its order details are incomplete.");
  }

  return {
    reference: String(transaction.reference),
    status: "paid",
    amountMinor: transaction.amount,
    currency: transaction.currency,
    customerName: String(customer.name).slice(0, 200),
    customerEmail: String(customer.email).slice(0, 320),
    customerPhone: String(customer.phone).slice(0, 80),
    deliveryAddress: String(customer.address).slice(0, 2000),
    items: items.map((item) => ({
      name: item.name.trim().slice(0, 300),
      qty: item.qty,
      price_usd: item.price_usd
    })),
    totalUsd: Number.isFinite(Number(metadata.total_usd)) ? Number(metadata.total_usd) : null,
    paidAt: transaction.paid_at || transaction.paidAt || new Date().toISOString()
  };
}

async function notifyMerchant(order, env) {
  const apiKey = env.RESEND_API_KEY;
  const from = env.RESEND_FROM_EMAIL;
  const to = env.ORDER_NOTIFICATION_EMAIL || "support@phillab.store";
  if (!apiKey || !from) return "not_configured";

  const items = order.items.map((item) => `
    <tr>
      <td style="padding:8px;border-bottom:1px solid #ddd">${escapeHtml(item.name)}</td>
      <td style="padding:8px;border-bottom:1px solid #ddd;text-align:center">${escapeHtml(item.qty)}</td>
      <td style="padding:8px;border-bottom:1px solid #ddd;text-align:right">$${escapeHtml(Number(item.price_usd).toFixed(2))}</td>
    </tr>`).join("");
  const amount = (order.amountMinor / 100).toFixed(2);
  const html = `
    <h1>Payment received — new Phillab Store order</h1>
    <p><strong>Reference:</strong> ${escapeHtml(order.reference)}</p>
    <p><strong>Paid:</strong> ${escapeHtml(order.currency)} ${escapeHtml(amount)}${order.totalUsd !== null ? ` (USD ${escapeHtml(order.totalUsd.toFixed(2))})` : ""}</p>
    <p><strong>Paid at:</strong> ${escapeHtml(order.paidAt)}</p>
    <h2>Customer</h2>
    <p>${escapeHtml(order.customerName)}<br>
    <a href="mailto:${escapeHtml(order.customerEmail)}">${escapeHtml(order.customerEmail)}</a><br>
    ${escapeHtml(order.customerPhone)}</p>
    <p><strong>Delivery address:</strong><br>${escapeHtml(order.deliveryAddress).replace(/\n/g, "<br>")}</p>
    <h2>Items</h2>
    <table style="width:100%;border-collapse:collapse">
      <thead><tr><th style="text-align:left;padding:8px">Product</th><th>Qty</th><th style="text-align:right">Unit price</th></tr></thead>
      <tbody>${items}</tbody>
    </table>`;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `phillab-order-${order.reference}`
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `Paid order ${order.reference} — ${order.currency} ${amount}`,
      html
    })
  });
  if (!response.ok) {
    throw new Error(`Order notification email failed (${response.status}).`);
  }
  return "sent";
}

export async function savePaidOrder(transaction, env) {
  if (!env.ORDERS_DB) throw new Error("Order storage is not configured (ORDERS_DB binding missing).");
  const order = normalizeOrder(transaction);
  await env.ORDERS_DB.prepare(`
    INSERT INTO orders (
      reference, status, amount_minor, currency,
      customer_name, customer_email, customer_phone, delivery_address,
      items_json, total_usd, paid_at, notification_status, notification_updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP)
    ON CONFLICT(reference) DO NOTHING
  `).bind(
    order.reference,
    order.status,
    order.amountMinor,
    order.currency,
    order.customerName,
    order.customerEmail,
    order.customerPhone,
    order.deliveryAddress,
    JSON.stringify(order.items),
    order.totalUsd,
    order.paidAt
  ).run();

  const saved = await env.ORDERS_DB.prepare(
    "SELECT * FROM orders WHERE reference = ?"
  ).bind(order.reference).first();
  if (!saved) throw new Error("Order could not be read after saving.");

  const claim = await env.ORDERS_DB.prepare(`
    UPDATE orders
    SET notification_status = 'sending', notification_updated_at = CURRENT_TIMESTAMP
    WHERE reference = ?
      AND (
        notification_status IN ('pending', 'failed', 'not_configured')
        OR (
          notification_status = 'sending'
          AND notification_updated_at < datetime('now', '-10 minutes')
        )
      )
  `).bind(order.reference).run();
  if (!claim.meta?.changes) {
    const current = await env.ORDERS_DB.prepare(
      "SELECT notification_status FROM orders WHERE reference = ?"
    ).bind(order.reference).first();
    return { saved, notificationStatus: current?.notification_status || "sending" };
  }

  try {
    const notificationStatus = await notifyMerchant(order, env);
    await env.ORDERS_DB.prepare(`
      UPDATE orders SET notification_status = ?, notification_updated_at = CURRENT_TIMESTAMP
      WHERE reference = ?
    `).bind(notificationStatus, order.reference).run();
    return { saved, notificationStatus };
  } catch (error) {
    await env.ORDERS_DB.prepare(`
      UPDATE orders SET notification_status = 'failed', notification_updated_at = CURRENT_TIMESTAMP
      WHERE reference = ?
    `).bind(order.reference).run();
    console.error("Merchant order notification failed:", error);
    return { saved, notificationStatus: "failed" };
  }
}
