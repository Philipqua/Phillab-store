import { reply, savePaidOrder, verifyPaystackTransaction } from "./_orders.js";

export async function onRequestGet({ request, env }) {
  const secret = env.PAYSTACK_SECRET_KEY;
  if (!secret) return reply({ error: "PAYSTACK_SECRET_KEY is not configured." }, 500);

  const reference = new URL(request.url).searchParams.get("reference");
  if (!reference) return reply({ error: "Reference is required." }, 400);

  let transaction;
  try {
    transaction = await verifyPaystackTransaction(reference, secret);
  } catch (error) {
    console.error(error);
    return reply({ error: "Unable to verify this payment right now." }, 502);
  }

  if (transaction.status !== "success") {
    return reply({
      status: transaction.status,
      paid: false,
      reference: transaction.reference
    });
  }

  try {
    const { notificationStatus } = await savePaidOrder(transaction, env);
    return reply({
      status: transaction.status,
      paid: true,
      order_saved: true,
      notification_status: notificationStatus,
      amount: transaction.amount / 100,
      currency: transaction.currency,
      reference: transaction.reference,
      paid_at: transaction.paid_at
    });
  } catch (error) {
    console.error(error);
    return reply({
      status: transaction.status,
      paid: true,
      order_saved: false,
      reference: transaction.reference,
      error: "Payment confirmed, but we couldn't save your order yet. Please contact support with this reference."
    }, 503);
  }
}
