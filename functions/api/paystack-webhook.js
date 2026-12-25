import { reply, savePaidOrder, verifyPaystackTransaction } from "./_orders.js";

async function isValidSignature(body, signature, secret) {
  if (!signature || !/^[a-f\d]{128}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["verify"]
  );
  const signatureBytes = Uint8Array.from(
    signature.match(/.{2}/g),
    (byte) => Number.parseInt(byte, 16)
  );
  return crypto.subtle.verify("HMAC", key, signatureBytes, body);
}

export async function onRequestPost({ request, env }) {
  const secret = env.PAYSTACK_SECRET_KEY;
  if (!secret) return reply({ error: "Webhook is not configured." }, 500);
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 1_000_000) return reply({ error: "Webhook payload is too large." }, 413);

  const body = await request.arrayBuffer();
  const signature = request.headers.get("x-paystack-signature");
  if (!await isValidSignature(body, signature, secret)) {
    return reply({ error: "Invalid webhook signature." }, 401);
  }

  let event;
  try {
    event = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return reply({ error: "Invalid webhook payload." }, 400);
  }
  if (event.event !== "charge.success" || !event.data?.reference) {
    return reply({ received: true, ignored: true });
  }

  try {
    const transaction = await verifyPaystackTransaction(event.data.reference, secret);
    if (transaction.status !== "success") {
      return reply({ received: true, paid: false });
    }
    const { notificationStatus } = await savePaidOrder(transaction, env);
    if (notificationStatus === "failed") {
      return reply({ error: "Order saved, but merchant notification failed." }, 503);
    }
    return reply({ received: true, order_saved: true, notification_status: notificationStatus });
  } catch (error) {
    console.error(error);
    return reply({ error: "Unable to process the verified order." }, 503);
  }
}
