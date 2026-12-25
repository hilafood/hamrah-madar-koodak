const CATALOG = {
  monthly: { title: "اشتراک کامل یک‌ماهه", price: 299000, days: 30, grants: ["kitchen_full", "monthly", "growth_full", "chef", "menuchin", "meal_plan", "foodpack_6-7", "foodpack_8-9", "foodpack_10-11", "foodpack_12+"] },
  quarterly: { title: "اشتراک کامل سه‌ماهه", price: 799000, days: 90, grants: ["kitchen_full", "quarterly", "growth_full", "chef", "menuchin", "meal_plan", "foodpack_6-7", "foodpack_8-9", "foodpack_10-11", "foodpack_12+"] },
  six_months: { title: "اشتراک کامل شش‌ماهه", price: 1399000, days: 180, grants: ["kitchen_full", "six_months", "growth_full", "chef", "menuchin", "meal_plan", "foodpack_6-7", "foodpack_8-9", "foodpack_10-11", "foodpack_12+"] },
  yearly: { title: "اشتراک کامل یک‌ساله", price: 2499000, days: 365, grants: ["kitchen_full", "yearly", "growth_full", "chef", "menuchin", "meal_plan", "foodpack_6-7", "foodpack_8-9", "foodpack_10-11", "foodpack_12+"] },
  "foodpack_6-7": { title: "بسته غذایی ۶ تا ۷ ماهگی", price: 99000, days: 30, grants: ["foodpack_6-7"] },
  "foodpack_8-9": { title: "بسته غذایی ۸ تا ۹ ماهگی", price: 99000, days: 30, grants: ["foodpack_8-9"] },
  "foodpack_10-11": { title: "بسته غذایی ۱۰ تا ۱۱ ماهگی", price: 99000, days: 30, grants: ["foodpack_10-11"] },
  "foodpack_12+": { title: "بسته غذایی ۱۲ ماه به بالا", price: 99000, days: 30, grants: ["foodpack_12+"] },
  growth: { title: "بخش تکامل کودک", price: 149000, days: 30, grants: ["growth_full"] },
  chef: { title: "دستیار هوشمند آشپز", price: 199000, days: 30, grants: ["chef"] },
  menuchin: { title: "منوچین", price: 149000, days: 30, grants: ["menuchin"] },
  meal_plan: { title: "برنامه غذا", price: 149000, days: 30, grants: ["meal_plan"] }
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const hex = bytes => [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
const hash = async value => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));

async function notifyEitaa(env, text, file) {
  if (!env.EITAA_TOKEN || !env.EITAA_CHAT_ID) throw new Error("Eitaa secrets are not configured");
  const base = `https://eitaayar.ir/api/${encodeURIComponent(env.EITAA_TOKEN)}`;
  if (file) {
    const form = new FormData();
    form.set("chat_id", env.EITAA_CHAT_ID);
    form.set("title", "درخواست اشتراک مامان‌یار");
    form.set("caption", text);
    form.set("file", file, file.name || "receipt");
    const response = await fetch(base + "/sendFile", { method: "POST", body: form });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok !== true) throw new Error("Eitaa file delivery failed");
  } else {
    const body = new URLSearchParams({ chat_id: env.EITAA_CHAT_ID, text, title: "درخواست اشتراک مامان‌یار" });
    const response = await fetch(base + "/sendMessage", { method: "POST", body });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok !== true) throw new Error("Eitaa message delivery failed");
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Database is not configured" }, 503);
  let form;
  try { form = await request.formData(); } catch { return json({ error: "Invalid form data" }, 400); }

  const file = form.get("receipt");
  const payer = String(form.get("payer_name") || "").trim().slice(0, 100);
  const phone = String(form.get("phone") || "").replace(/[^0-9+]/g, "").slice(0, 20);
  const tracking = String(form.get("tracking_number") || "").trim().slice(0, 80);
  const planId = String(form.get("plan_id") || "").trim();
  let selected = [];
  try { selected = JSON.parse(String(form.get("items") || "[]")); } catch {}
  if (!file || typeof file.arrayBuffer !== "function" || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
    return json({ error: "رسید باید تصویر JPG، PNG یا WebP و حداکثر ۵ مگابایت باشد." }, 400);
  }
  if (payer.length < 2 || phone.length < 8 || tracking.length < 3) return json({ error: "نام پرداخت‌کننده، شماره تماس و شماره پیگیری الزامی است." }, 400);

  const chosen = planId ? [planId] : Array.isArray(selected) ? [...new Set(selected.map(x => String(x?.id || x)).slice(0, 5))] : [];
  if (!chosen.length || chosen.some(id => !CATALOG[id])) return json({ error: "بسته انتخاب‌شده معتبر نیست." }, 400);
  if (chosen.length > 1 && chosen.some(id => ["monthly","quarterly","six_months","yearly"].includes(id))) return json({ error: "اشتراک کامل را جداگانه ثبت کنید." }, 400);

  const items = chosen.map(id => ({ id, ...CATALOG[id] }));
  const amount = items.reduce((sum, item) => sum + item.price, 0);
  const requestId = crypto.randomUUID();
  const accessKey = hex(crypto.getRandomValues(new Uint8Array(32)));
  const accessHash = await hash(accessKey);
  const recent = await env.DB.prepare("SELECT id FROM payment_requests WHERE phone = ? AND status = 'pending' AND created_at > ? LIMIT 1").bind(phone, new Date(Date.now() - 60000).toISOString()).first();
  if (recent) return json({ error: "یک درخواست با همین شماره در حال بررسی است؛ کمی بعد دوباره تلاش کنید." }, 429);
  const now = new Date().toISOString();
  const meta = items.map(x => ({ id: x.id, title: x.title, price: x.price, days: x.days, grants: x.grants }));
  await env.DB.prepare(
    "INSERT INTO payment_requests (id, payer_name, phone, tracking_number, items_json, amount, status, access_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
  ).bind(requestId, payer, phone, tracking, JSON.stringify(meta), amount, accessHash, now).run();

  const message = [
    "🧾 درخواست پرداخت جدید مامان‌یار",
    `شناسه: ${requestId}`,
    `پرداخت‌کننده: ${esc(payer)}`,
    `موبایل: ${esc(phone)}`,
    `شماره پیگیری: ${esc(tracking)}`,
    `بسته‌ها: ${meta.map(x => esc(x.title)).join("، ")}`,
    `مبلغ محاسبه‌شده: ${amount.toLocaleString("fa-IR")} تومان`,
    "وضعیت: در انتظار بررسی مدیر",
    "برای تأیید یا رد، از پنل امن مدیر استفاده کنید."
  ].join("\n");

  try {
    await notifyEitaa(env, message, file);
  } catch (error) {
    await env.DB.prepare("DELETE FROM payment_requests WHERE id = ?").bind(requestId).run();
    return json({ error: "ارسال رسید به کانال انجام نشد؛ درخواست ثبت نشد. تنظیمات اتصال ایتا را بررسی کنید." }, 502);
  }
  return json({ ok: true, requestId, accessKey, status: "pending", amount });
}
