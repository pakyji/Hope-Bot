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

function withTimeout(promise, timeoutMs) {
    return Promise.race([
        promise,
        new Promise((resolve) => { const t = setTimeout(() => resolve("__timeout__"), timeoutMs); if (t.unref) t.unref(); }),
    ]);
}

// Public profile signals for a registered number. Each field is
// true/false/text when WhatsApp answers, null when privacy or an
// error hides it ("not public" in the reply) — never guessed.
// Restricted/banned state is NOT exposed by WhatsApp and is never
// reported here.
async function fetchProfileInfo(sock, jid, timeoutMs) {
    const profile = { photo: null, about: null, business: null, category: null };
    const jobs = [];
    if (typeof sock.profilePictureUrl === "function") {
        jobs.push(withTimeout(sock.profilePictureUrl(jid, "preview"), timeoutMs)
            .then((url) => { profile.photo = url === "__timeout__" ? null : Boolean(url); })
            .catch(() => { profile.photo = null; }));
    }
    if (typeof sock.fetchStatus === "function") {
        jobs.push(withTimeout(sock.fetchStatus(jid), timeoutMs)
            .then((list) => {
                const entry = Array.isArray(list) ? list[0] : null;
                const text = entry && entry.status ? entry.status.status : null;
                profile.about = typeof text === "string" && text.trim()
                    ? text.trim().replace(/\s+/g, " ").slice(0, 100)
                    : null;
            })
            .catch(() => { profile.about = null; }));
    }
    if (typeof sock.getBusinessProfile === "function") {
        jobs.push(withTimeout(sock.getBusinessProfile(jid), timeoutMs)
            .then((biz) => {
                if (biz === "__timeout__") { profile.business = null; return; }
                profile.business = Boolean(biz && (biz.wid || biz.description || biz.category));
                if (profile.business && biz.category) {
                    profile.category = String(biz.category).trim().slice(0, 60) || null;
                }
            })
            .catch(() => { profile.business = null; }));
    }
    await Promise.allSettled(jobs);
    return profile;
}

// Check one normalized number.
// Returns { ok:true, registered:boolean, profile? } or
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
        if (!hit) return { ok: true, registered: false };
        const jid = hit.jid || `${digits}@s.whatsapp.net`;
        const profile = await fetchProfileInfo(sock, jid, Math.min(timeoutMs, 8000));
        return { ok: true, registered: true, profile };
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
    fetchProfileInfo,
    defaultSockProvider,
};
