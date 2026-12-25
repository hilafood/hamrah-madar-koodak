const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));

function authorized(request, env) {
  const supplied = request.headers.get("x-admin-secret") || "";
  return Boolean(env.ADMIN_SECRET && supplied.length >= 24 && supplied === env.ADMIN_SECRET);
}
async function notify(env, text) {
  if (!env.EITAA_TOKEN || !env.EITAA_CHAT_ID) return;
  const body = new URLSearchParams({ chat_id: env.EITAA_CHAT_ID, text, title: "وضعیت درخواست مامان‌یار" });
  await fetch(`https://eitaayar.ir/api/${encodeURIComponent(env.EITAA_TOKEN)}/sendMessage`, { method: "POST", body });
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: "Database is not configured" }, 503);
  if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);
  const result = await env.DB.prepare(
    "SELECT id, payer_name, phone, tracking_number, items_json, amount, status, created_at FROM payment_requests ORDER BY created_at DESC LIMIT 100"
  ).all();
  return json({ requests: (result.results || []).map(row => ({ ...row, items: JSON.parse(row.items_json || "[]") })) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Database is not configured" }, 503);
  if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const id = String(body.id || "");
  const action = String(body.action || "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["approve", "reject"].includes(action)) return json({ error: "Invalid action" }, 400);
  const row = await env.DB.prepare("SELECT * FROM payment_requests WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "درخواست پیدا نشد." }, 404);
  if (row.status !== "pending") return json({ error: "این درخواست قبلاً بررسی شده است." }, 409);

  const now = new Date();
  if (action === "reject") {
    await env.DB.prepare("UPDATE payment_requests SET status = 'rejected', reviewed_at = ? WHERE id = ? AND status = 'pending'")
      .bind(now.toISOString(), id).run();
    await notify(env, `درخواست مامان‌یار رد شد. شناسه: ${id} | پرداخت‌کننده: ${esc(row.payer_name)}`);
    return json({ ok: true, status: "rejected" });
  }

  const items = JSON.parse(row.items_json || "[]");
  if (!items.length || items.some(item => !Number.isInteger(item.days) || item.days < 1 || !Array.isArray(item.grants))) {
    return json({ error: "اطلاعات بسته نامعتبر است." }, 500);
  }
  const batch = [];
  for (const item of items) {
    const expires = new Date(now.getTime() + item.days * 86400000).toISOString();
    for (const grant of item.grants) {
      batch.push(env.DB.prepare(
        "INSERT OR IGNORE INTO entitlements (id, request_id, entitlement_id, starts_at, expires_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), id, grant, now.toISOString(), expires));
    }
  }
  batch.push(env.DB.prepare("UPDATE payment_requests SET status = 'approved', reviewed_at = ? WHERE id = ? AND status = 'pending'")
    .bind(now.toISOString(), id));
  await env.DB.batch(batch);
  await notify(env, `✅ پرداخت مامان‌یار تأیید شد. شناسه: ${id} | پرداخت‌کننده: ${esc(row.payer_name)} | دسترسی فعال شد.`);
  return json({ ok: true, status: "approved" });
}
