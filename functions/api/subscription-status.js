const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const hex = bytes => [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
const hash = async value => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: "Database is not configured" }, 503);
  const key = new URL(request.url).searchParams.get("key") || "";
  if (!/^[a-f0-9]{64}$/.test(key)) return json({ entitlements: [] });
  const accessHash = await hash(key);
  const result = await env.DB.prepare(
    "SELECT e.entitlement_id, e.starts_at, e.expires_at FROM entitlements e JOIN payment_requests p ON p.id = e.request_id WHERE p.access_hash = ? AND p.status = 'approved' AND e.expires_at > ?"
  ).bind(accessHash, new Date().toISOString()).all();
  return json({ entitlements: (result.results || []).map(row => ({
    id: row.entitlement_id, startsAt: row.starts_at, expiresAt: row.expires_at
  })) });
}
