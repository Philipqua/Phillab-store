export async function onRequestGet(context) {
  const cors = {
    "Access-Control-Allow-Origin": "https://phillab.store",
    "Content-Type": "application/json",
  };

  try {
    const secret = context.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured");

    const url = new URL(context.request.url);
    const reference = url.searchParams.get("reference");
    if (!reference) throw new Error("Reference is required");

    const res = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${secret}` } }
    );

    const data = await res.json();
    if (!data.status) throw new Error(data.message || "Verification failed");

    const tx = data.data;
    return new Response(
      JSON.stringify({
        status: tx.status,
        paid: tx.status === "success",
        amount: tx.amount / 100,
        currency: tx.currency,
        reference: tx.reference,
        paid_at: tx.paid_at,
        customer: tx.customer?.email,
      }),
      { headers: cors }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: cors });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "https://phillab.store",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
