// waNumberCheck.js — WhatsApp number registration check for the
// Telegram BotFather bot (@MrLondaBot). One number at a time, using
// Hope Bot's own Baileys session. No bulk/list checking.

const USAGE = "Send one number with country code.\nExample: +14155550123";

// Pure-number text: digits with optional +, spaces, dashes, dots,
// parentheses. Anything with letters is not a number attempt.
function isNumberAttempt(text) {
    const t = String(text || "").trim();
    return t.length > 0 && /^\+?[\d\s().-]+$/.test(t) && /\d/.test(t);
}

// Normalize to digits only. Returns null when not a plausible
// international number (7-15 digits, country code included).
function normalizeNumber(text) {
    const t = String(text || "").trim();
    if (!isNumberAttempt(t)) return null;
    let digits = t.replace(/\D/g, "");
    if (digits.startsWith("00")) digits = digits.slice(2);
    if (digits.length < 7 || digits.length > 15) return null;
    if (digits.startsWith("0")) return null;
    return digits;
}

// Small per-user rate limiter: cooldown between checks plus a
// per-minute cap, so the bot cannot be used for bulk enumeration.
function createRateLimiter(opts) {
    const o = opts || {};
    const cooldownMs = Number.isFinite(o.cooldownMs) ? o.cooldownMs : 3000;
    const maxPerMinute = Number.isFinite(o.maxPerMinute) ? o.maxPerMinute : 5;
    const now = typeof o.now === "function" ? o.now : Date.now;
    const hits = new Map(); // userId -> [timestamps]

    function allow(userId) {
        const id = String(userId || "unknown");
        const t = now();
        const list = (hits.get(id) || []).filter((ts) => t - ts < 60000);
        if (list.length && t - list[list.length - 1] < cooldownMs) {
            hits.set(id, list);
            return false;
        }
        if (list.length >= maxPerMinute) {
            hits.set(id, list);
            return false;
        }
        list.push(t);
        hits.set(id, list);
        if (hits.size > 5000) {
            for (const [key, value] of hits) {
                if (!value.length || t - value[value.length - 1] >= 60000) hits.delete(key);
            }
        }
        return true;
    }
    return { allow };
}

// Default sock provider: Hope's primary Baileys session, only when
// the session manager says it is open. Falls back to the legacy
// global sock when no session entry exists yet.
function defaultSockProvider() {
    try {
        const sessionManager = require("./sessionManager");
        const primary = sessionManager.manager.primary();
        if (primary) {
            return primary.state === "open" ? primary.sock : null;
        }
    } catch (_e) { /* fall through to legacy global */ }
    const sock = global.__gaySock || null;
    if (sock && sock.ws && sock.ws.readyState !== 1) return null;
    return sock;
}

// Check one normalized number.
// Returns { ok:true, registered:boolean } or
// { ok:false, code:"offline"|"error" }.
async function checkWhatsAppNumber(digits, opts) {
    const o = opts || {};
    const provider = typeof o.getSock === "function" ? o.getSock : defaultSockProvider;
    let sock = null;
    try { sock = provider(); } catch (_e) { sock = null; }
    if (!sock || typeof sock.onWhatsApp !== "function") {
        return { ok: false, code: "offline" };
    }
    const timeoutMs = Number.isFinite(o.timeoutMs) ? o.timeoutMs : 15000;
    try {
        const res = await Promise.race([
            sock.onWhatsApp(digits),
            new Promise((resolve) => { const t = setTimeout(() => resolve(null), timeoutMs); if (t.unref) t.unref(); }),
        ]);
        if (!Array.isArray(res)) return { ok: false, code: "offline" };
        const hit = res.find((r) => r && r.exists);
        return { ok: true, registered: Boolean(hit) };
    } catch (_e) {
        return { ok: false, code: "offline" };
    }
}

module.exports = {
    USAGE,
    isNumberAttempt,
    normalizeNumber,
    createRateLimiter,
    checkWhatsAppNumber,
    defaultSockProvider,
};
