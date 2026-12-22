const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export async function onRequestGet({ request, env }) {
  const reference = new URL(request.url).searchParams.get("reference");
  if (!reference) return reply({ paid: false }, 400);

  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}` } }
  );
  const data = await res.json();
  return reply({ paid: data?.data?.status === "success", reference });
}
