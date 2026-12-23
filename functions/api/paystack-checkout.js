export async function onRequestPost(context) {
  const cors = {
    "Access-Control-Allow-Origin": "https://phillab.store",
    "Content-Type": "application/json",
  };

  try {
    const secret = context.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured");

    const body = await context.request.json();
    const { email, items, callback_url } = body;

    if (!email) throw new Error("Email is required");
    if (!items || !Array.isArray(items) || items.length === 0) throw new Error("Cart is empty");

    // Fetch live USD -> GHS rate
    let rate = 1;
    try {
      const rateRes = await fetch("https://open.er-api.com/v6/latest/USD");
      const rateData = await rateRes.json();
      rate = rateData?.rates?.GHS || 1;
    } catch (e) {}

    const totalUSD = items.reduce((sum, i) => sum + (parseFloat(i.price) || 0) * (i.qty || 1), 0);
    const totalGHS = totalUSD * rate;
    const amountPesewas = Math.round(totalGHS * 100); // Paystack uses pesewas

    if (amountPesewas < 100) throw new Error("Order total is too small to charge");

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        amount: amountPesewas,
        currency: "GHS",
        callback_url: callback_url || "https://phillab.store/checkout-success.html",
        metadata: { items, totalUSD, rate },
      }),
    });

    const data = await res.json();
    if (!data.status) throw new Error(data.message || "Paystack initialization failed");

    return new Response(
      JSON.stringify({
        authorization_url: data.data.authorization_url,
        access_code: data.data.access_code,
        reference: data.data.reference,
        amountGHS: totalGHS,
        rate,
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
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
