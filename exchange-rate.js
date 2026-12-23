// Live USD to GHS rate, cached for one hour
export async function getUsdGhsRate(env) {
  const cache = globalThis.caches?.default;
  const key = "https://rate.internal/usd-ghs";
  const hit = cache && (await cache.match(key));
  if (hit) return (await hit.json()).rate;

  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD");
    const rate = (await res.json())?.rates?.GHS;
    if (!(rate > 0)) throw new Error("No GHS rate");
    if (cache) {
      await cache.put(key, new Response(JSON.stringify({ rate }), {
        headers: { "Cache-Control": "max-age=3600" }
      }));
    }
    return rate;
  } catch {
    // Backup if the rate service is down
    const backup = parseFloat(env.USD_GHS_RATE);
    return backup > 0 ? backup : null;
  }
}

export async function onRequestGet({ env }) {
  const rate = await getUsdGhsRate(env);
  return new Response(JSON.stringify(rate ? { rate } : { error: "Rate unavailable" }), {
    status: rate ? 200 : 503,
    headers: { "Content-Type": "application/json" }
  });
}
