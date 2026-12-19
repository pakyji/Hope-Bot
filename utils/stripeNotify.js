// stripeNotify.js — Stripe -> WhatsApp notifications.
//
// Stripe POSTs events to /stripe-webhook. Every delivery is verified
// with the Stripe-Signature header (t=<ts>,v1=<hmac>) against env
// STRIPE_WEBHOOK_SECRET (timing-safe, 5-minute tolerance). When the
// secret is not set the endpoint is disabled (503) — never an open
// relay. Short English alerts go to the main group. Card, bank and
// customer details are NEVER included — only event type, amount and
// currency.
const crypto = require("node:crypto");
const { getMainGroupJid } = require("./mainGroup");

const TOLERANCE_SEC = 300;
const MAX_SEEN = 500;
const seen = new Set();
const seenOrder = [];

function webhookSecret() {
    return String(process.env.STRIPE_WEBHOOK_SECRET || "").trim();
}
function isConfigured() { return Boolean(webhookSecret()); }

// Verify Stripe-Signature: v1 = HMAC_SHA256(secret, "<t>.<rawBody>").
function signatureOk(rawBody, header, nowSec) {
    const secret = webhookSecret();
    if (!secret || !header) return false;
    let t = null;
    const sigs = [];
    for (const part of String(header).split(",")) {
        const [k, v] = part.split("=").map((s) => (s || "").trim());
        if (k === "t") t = Number(v);
        if (k === "v1" && v) sigs.push(v);
    }
    if (!t || !sigs.length) return false;
    const now = nowSec || Math.floor(Date.now() / 1000);
    if (Math.abs(now - t) > TOLERANCE_SEC) return false;
    const body = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
    const expected = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    return sigs.some((s) => s.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

function remember(id) {
    if (!id) return false;
    if (seen.has(id)) return true;
    seen.add(id); seenOrder.push(id);
    if (seenOrder.length > MAX_SEEN) seen.delete(seenOrder.shift());
    return false;
}

function money(cents, currency) {
    const n = Number(cents);
    if (!Number.isFinite(n)) return "";
    const cur = String(currency || "").toUpperCase();
    const sym = cur === "EUR" ? "€" : cur === "USD" ? "$" : cur === "GBP" ? "£" : "";
    return sym ? sym + (n / 100).toFixed(2) : `${(n / 100).toFixed(2)} ${cur}`;
}

// Returns WhatsApp text or null (event not relayed).
function formatStripeEvent(evt) {
    const type = String((evt && evt.type) || "");
    const obj = (evt && evt.data && evt.data.object) || {};
    if (type === "checkout.session.completed" || type === "payment_intent.succeeded" || type === "charge.succeeded") {
        const amt = money(obj.amount_total != null ? obj.amount_total : obj.amount, obj.currency);
        return `💳 *Stripe payment received*${amt ? `\n${amt}` : ""}`;
    }
    if (type === "payment_intent.payment_failed" || type === "charge.failed") {
        const amt = money(obj.amount, obj.currency);
        return `⚠️ *Stripe payment failed*${amt ? `\n${amt}` : ""}`;
    }
    if (type === "payout.paid" || type === "payout.created") {
        const amt = money(obj.amount, obj.currency);
        const when = obj.arrival_date ? `\nArrival: ${new Date(obj.arrival_date * 1000).toISOString().slice(0, 10)}` : "";
        return `🏦 *Stripe payout ${type === "payout.paid" ? "paid" : "created"}*${amt ? `\n${amt}` : ""}${when}`;
    }
    if (type === "payout.failed") {
        const amt = money(obj.amount, obj.currency);
        return `⚠️ *Stripe payout failed*${amt ? `\n${amt}` : ""}\nCheck the Stripe dashboard.`;
    }
    if (type === "customer.subscription.created" || type === "customer.subscription.deleted" || type === "customer.subscription.updated") {
        const item = obj.items && obj.items.data && obj.items.data[0];
        const price = item && item.price;
        const amt = price ? money(price.unit_amount, price.currency) : "";
        const label = type.endsWith("created") ? "new subscription" : type.endsWith("deleted") ? "subscription cancelled" : "subscription updated";
        return `🔁 *Stripe ${label}*${amt ? `\n${amt}` : ""}${obj.status ? `\nStatus: ${obj.status}` : ""}`;
    }
    if (type === "invoice.paid" || type === "invoice.payment_failed") {
        const amt = money(obj.amount_paid != null ? obj.amount_paid : obj.amount_due, obj.currency);
        return type === "invoice.paid"
            ? `🧾 *Stripe invoice paid*${amt ? `\n${amt}` : ""}`
            : `⚠️ *Stripe invoice payment failed*${amt ? `\n${amt}` : ""}`;
    }
    if (type === "charge.dispute.created") {
        const amt = money(obj.amount, obj.currency);
        return `🚨 *Stripe dispute opened*${amt ? `\n${amt}` : ""}\nCheck the Stripe dashboard.`;
    }
    return null;
}

async function handleStripeWebhook({ headers, rawBody, sock }) {
    if (!isConfigured()) return { code: 503, body: { ok: false, error: "stripe webhook not configured" } };
    headers = headers || {};
    if (!signatureOk(rawBody, headers["stripe-signature"])) {
        return { code: 401, body: { ok: false, error: "bad signature" } };
    }
    let evt;
    try { evt = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "{}")); }
    catch (_e) { return { code: 400, body: { ok: false, error: "bad json" } }; }
    if (remember(String(evt.id || ""))) return { code: 200, body: { ok: true, duplicate: true } };
    const text = formatStripeEvent(evt);
    if (!text) return { code: 200, body: { ok: true, skipped: "event" } };
    if (!sock) return { code: 503, body: { ok: false, error: "whatsapp not connected" } };
    const jid = getMainGroupJid();
    if (!jid) return { code: 503, body: { ok: false, error: "no main group set" } };
    await sock.sendMessage(jid, { text: text.slice(0, 1000) });
    return { code: 200, body: { ok: true, sent: true } };
}

module.exports = { handleStripeWebhook, formatStripeEvent, signatureOk, isConfigured, _resetSeen: () => { seen.clear(); seenOrder.length = 0; } };
