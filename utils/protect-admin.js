// protect-admin.js — admin-abuse / ban-protection helpers for Hope Bot.
// Standalone (no deps, CommonJS, same style as utils/bigPack.js).
// NOT wired into any command yet — integration is a separate, approved step.
//
// What it adds over the current commands (kick/add/promote/demote/ban/mute/
// clear/tagall/...), which today rely only on B.requireAdmin/B.requireOwner:
//   1. isAdmin via fresh groupMetadata (fail-closed), LID-aware.
//   2. Owner-only = the owner ONLY: exactly ONE number, from env/options.
//      No co-founder, no CLEAR_NUMBERS list, no suffix matching,
//      no "fromMe means owner" shortcut. Unset owner => nobody is owner.
//   3. Destructive-action rate cap (sliding window, per actor + per group)
//      and a hard max-targets-per-call cap.
//   4. Confirm-before-mass-action token: bound to actor+group+action+targets,
//      short TTL, single-use, stored hashed.
//   5. Audit log with secrets stripped and numbers masked.
//
// Usage (future integration, per command):
//   const P = require("../utils/protect-admin");
//   const g = await P.guardDestructive({ sock, msg, groupJid: sender,
//       action: "kick", targets: toKick, confirmToken: argsConfirm });
//   if (!g.ok) return B.send(sock, msg, sender, g.message);

"use strict";

const crypto = require("crypto");

// ---------------------------------------------------------------- helpers
function digitsOf(jid) {
    return String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}
function isGroupJid(jid) { return String(jid || "").endsWith("@g.us"); }
function isLidJid(jid) { return String(jid || "").endsWith("@lid"); }

// Mask a JID/number for logs: keep country-ish prefix + last 2, hide middle.
// "15550101234@s.whatsapp.net" -> "155***34"
function maskJid(jid) {
    const d = digitsOf(jid);
    if (!d) return "?";
    if (d.length <= 5) return "***";
    return d.slice(0, 3) + "***" + d.slice(-2);
}
function maskGroup(jid) {
    const d = digitsOf(jid);
    return d ? "group:" + d.slice(0, 4) + "***" + d.slice(-2) : "group:?";
}

const SECRET_KEY_RE = /token|secret|password|passwd|cookie|npsso|api[_-]?key|auth|session|credential/i;
// Deep-sanitize an audit payload: drop secret-looking keys, mask long digit
// runs (phone numbers / JIDs), cap string length. Never log raw message text
// by default — callers pass counts/reasons, not bodies.
function sanitize(value, depth) {
    depth = depth || 0;
    if (depth > 4) return "[depth]";
    if (value == null) return value;
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (typeof value === "string") {
        return value
            .replace(/\d{7,}/g, (m) => m.slice(0, 3) + "***" + m.slice(-2))
            .slice(0, 200);
    }
    if (Array.isArray(value)) return value.slice(0, 20).map((v) => sanitize(v, depth + 1));
    if (typeof value === "object") {
        const out = {};
        for (const k of Object.keys(value).slice(0, 30)) {
            if (SECRET_KEY_RE.test(k)) { out[k] = "[redacted]"; continue; }
            out[k] = sanitize(value[k], depth + 1);
        }
        return out;
    }
    return String(value).slice(0, 200);
}

function sha256(s) { return crypto.createHash("sha256").update(String(s)).digest("hex"); }

// ------------------------------------------------------------- defaults
// Conservative, ban-protection-first. All overridable via options/env in code.
const DEFAULT_LIMITS = {
    // action -> { maxTargetsPerCall, actorMax (targets), actorWindowMs,
    //             groupMax (targets), groupWindowMs, confirmAbove }
    kick:      { maxTargetsPerCall: 5,  actorMax: 10, actorWindowMs: 3600e3, groupMax: 20, groupWindowMs: 3600e3, confirmAbove: 3 },
    ban:       { maxTargetsPerCall: 5,  actorMax: 10, actorWindowMs: 3600e3, groupMax: 20, groupWindowMs: 3600e3, confirmAbove: 3 },
    demote:    { maxTargetsPerCall: 3,  actorMax: 6,  actorWindowMs: 3600e3, groupMax: 10, groupWindowMs: 3600e3, confirmAbove: 1 },
    promote:   { maxTargetsPerCall: 3,  actorMax: 6,  actorWindowMs: 3600e3, groupMax: 10, groupWindowMs: 3600e3, confirmAbove: 1 },
    add:       { maxTargetsPerCall: 5,  actorMax: 10, actorWindowMs: 3600e3, groupMax: 20, groupWindowMs: 3600e3, confirmAbove: 3 },
    mute:      { maxTargetsPerCall: 1,  actorMax: 6,  actorWindowMs: 3600e3, groupMax: 6,  groupWindowMs: 3600e3, confirmAbove: Infinity },
    groupclose:{ maxTargetsPerCall: 1,  actorMax: 6,  actorWindowMs: 3600e3, groupMax: 6,  groupWindowMs: 3600e3, confirmAbove: Infinity },
    revoke:    { maxTargetsPerCall: 1,  actorMax: 4,  actorWindowMs: 3600e3, groupMax: 4,  groupWindowMs: 3600e3, confirmAbove: Infinity },
    setname:   { maxTargetsPerCall: 1,  actorMax: 6,  actorWindowMs: 3600e3, groupMax: 6,  groupWindowMs: 3600e3, confirmAbove: Infinity },
    setdesc:   { maxTargetsPerCall: 1,  actorMax: 6,  actorWindowMs: 3600e3, groupMax: 6,  groupWindowMs: 3600e3, confirmAbove: Infinity },
    delete:    { maxTargetsPerCall: 1,  actorMax: 30, actorWindowMs: 600e3,  groupMax: 60, groupWindowMs: 600e3,  confirmAbove: Infinity },
    tagall:    { maxTargetsPerCall: 1,  actorMax: 4,  actorWindowMs: 3600e3, groupMax: 6,  groupWindowMs: 3600e3, confirmAbove: Infinity },
    hidetag:   { maxTargetsPerCall: 1,  actorMax: 4,  actorWindowMs: 3600e3, groupMax: 6,  groupWindowMs: 3600e3, confirmAbove: Infinity },
    // clear deletes up to ~1000 messages: owner-only + always confirm + rare.
    clear:     { maxTargetsPerCall: 1,  actorMax: 1,  actorWindowMs: 3600e3, groupMax: 1,  groupWindowMs: 3600e3, confirmAbove: 0, ownerOnly: true },
    broadcast: { maxTargetsPerCall: 1,  actorMax: 2,  actorWindowMs: 3600e3, groupMax: 2,  groupWindowMs: 3600e3, confirmAbove: 0, ownerOnly: true },
    autopromote:{ maxTargetsPerCall: 1, actorMax: 2,  actorWindowMs: 3600e3, groupMax: 2,  groupWindowMs: 3600e3, confirmAbove: 0, ownerOnly: true },
};
const FALLBACK_LIMIT = { maxTargetsPerCall: 5, actorMax: 10, actorWindowMs: 3600e3, groupMax: 20, groupWindowMs: 3600e3, confirmAbove: 3 };

// ---------------------------------------------------------------- factory
function createProtectAdmin(options) {
    const opts = options || {};
    const now = typeof opts.now === "function" ? opts.now : () => Date.now();
    const limits = Object.assign({}, DEFAULT_LIMITS, opts.limits || {});
    const confirmTtlMs = opts.confirmTtlMs || 2 * 60e3;
    const auditMax = opts.auditMax || 500;
    const auditSink = typeof opts.auditSink === "function" ? opts.auditSink : null;

    // Owner: exactly one number. Options win, else env. Deliberately NOT
    // CLEAR_NUMBERS (a list) and NOT any hardcoded number in this file.
    function ownerDigits() {
        const raw = opts.ownerNumber ||
            process.env.PROTECT_OWNER_NUMBER || process.env.OWNER_NUMBER || "";
        const d = String(raw).replace(/\D/g, "");
        return d.length >= 7 ? d : "";
    }

    // ------------------------------------------------------------ audit
    const auditRing = [];
    function audit(event) {
        const e = sanitize(Object.assign({ ts: new Date(now()).toISOString() }, event || {}));
        auditRing.push(e);
        if (auditRing.length > auditMax) auditRing.splice(0, auditRing.length - auditMax);
        if (auditSink) { try { auditSink(e); } catch (_) { /* never break bot */ } }
        return e;
    }
    function getAuditLog() { return auditRing.slice(); }

    // ------------------------------------------------------- identity
    // Candidate sender JIDs from a Baileys msg. remoteJid counts only in DM
    // (in a group it is the group, not the person).
    function senderCandidates(msg) {
        const key = (msg && msg.key) || {};
        const out = [key.participant, key.participantAlt, key.participantPn];
        if (key.remoteJid && !isGroupJid(key.remoteJid)) out.push(key.remoteJid, key.remoteJidAlt);
        return out.filter(Boolean);
    }
    function actorJid(msg, groupJid) {
        const c = senderCandidates(msg);
        return c[0] || groupJid || "";
    }

    // Resolve a LID participant to phone digits via group metadata.
    async function resolvePhoneDigits(sock, msg, groupJid) {
        const cands = senderCandidates(msg);
        for (const c of cands) {
            if (!isLidJid(c) && digitsOf(c)) return digitsOf(c);
        }
        const lid = cands.find(isLidJid);
        if (lid && sock && typeof sock.groupMetadata === "function" && isGroupJid(groupJid)) {
            try {
                const meta = await sock.groupMetadata(groupJid);
                const p = (meta.participants || []).find((x) => x.id === lid || x.lid === lid);
                if (p) return digitsOf(p.phoneNumber) || digitsOf(p.id);
            } catch (_) { /* fail closed below */ }
        }
        return "";
    }

    // Owner = owner only, exact digit equality. No suffix/endsWith match
    // (clearChat.js has one — a short env entry would widen access),
    // no fromMe shortcut (whoever holds the bot session is not proof).
    async function isOwner(sock, msg, groupJid) {
        const owner = ownerDigits();
        if (!owner) return false; // unset => fail closed
        for (const c of senderCandidates(msg)) {
            if (!isLidJid(c) && digitsOf(c) === owner) return true;
        }
        const resolved = await resolvePhoneDigits(sock, msg, groupJid);
        return !!resolved && resolved === owner;
    }

    function findParticipant(meta, msg) {
        if (!meta || !Array.isArray(meta.participants)) return null;
        const cands = senderCandidates(msg);
        const candDigits = cands.filter((c) => !isLidJid(c)).map(digitsOf).filter(Boolean);
        return meta.participants.find((p) =>
            cands.includes(p.id) || (p.lid && cands.includes(p.lid)) ||
            candDigits.includes(digitsOf(p.phoneNumber)) ||
            candDigits.includes(digitsOf(p.id))) || null;
    }

    // isAdmin via FRESH groupMetadata every call (no cache: a just-demoted
    // admin must lose access immediately). Fail-closed on any error.
    // Returns detail object; use .admin for the boolean.
    async function checkAdmin(sock, msg, groupJid) {
        const owner = await isOwner(sock, msg, groupJid);
        if (!isGroupJid(groupJid) || !sock || typeof sock.groupMetadata !== "function") {
            return { admin: false, superadmin: false, owner, participant: null, reason: "not-group" };
        }
        let meta;
        try { meta = await sock.groupMetadata(groupJid); }
        catch (_) { return { admin: false, superadmin: false, owner, participant: null, reason: "metadata-error" }; }
        const p = findParticipant(meta, msg);
        const role = p && p.admin;
        return {
            admin: role === "admin" || role === "superadmin",
            superadmin: role === "superadmin",
            owner,
            participant: p || null,
            meta,
            reason: p ? (role ? "admin" : "member") : "not-participant",
        };
    }
    async function isAdmin(sock, msg, groupJid) {
        return (await checkAdmin(sock, msg, groupJid)).admin;
    }

    // ------------------------------------------------------- rate cap
    // Sliding window of {at, count}. Keyed actor|action and group|action.
    const windows = new Map();
    function windowSum(key, windowMs, t) {
        const arr = (windows.get(key) || []).filter((e) => t - e.at < windowMs);
        windows.set(key, arr);
        return { arr, sum: arr.reduce((s, e) => s + e.count, 0) };
    }
    function retryAfterMs(arr, windowMs, t, need, max) {
        let excess = arr.reduce((s, e) => s + e.count, 0) + need - max;
        for (const e of arr) { // oldest first
            excess -= e.count;
            if (excess <= 0) return Math.max(0, e.at + windowMs - t);
        }
        return windowMs;
    }
    // Check WITHOUT recording (for preview), then consume() to record.
    function checkRate(actor, groupJid, action, count) {
        const lim = limits[action] || FALLBACK_LIMIT;
        const n = Math.max(1, count || 1);
        const t = now();
        if (n > lim.maxTargetsPerCall) {
            return { ok: false, reason: "too-many-targets", maxTargetsPerCall: lim.maxTargetsPerCall, retryAfterMs: 0 };
        }
        const aKey = "a|" + digitsOf(actor) + "|" + action;
        const gKey = "g|" + String(groupJid || "") + "|" + action;
        const a = windowSum(aKey, lim.actorWindowMs, t);
        if (a.sum + n > lim.actorMax) {
            return { ok: false, reason: "actor-rate", retryAfterMs: retryAfterMs(a.arr, lim.actorWindowMs, t, n, lim.actorMax), remaining: Math.max(0, lim.actorMax - a.sum) };
        }
        const g = windowSum(gKey, lim.groupWindowMs, t);
        if (g.sum + n > lim.groupMax) {
            return { ok: false, reason: "group-rate", retryAfterMs: retryAfterMs(g.arr, lim.groupWindowMs, t, n, lim.groupMax), remaining: Math.max(0, lim.groupMax - g.sum) };
        }
        return { ok: true, remaining: Math.min(lim.actorMax - a.sum - n, lim.groupMax - g.sum - n) };
    }
    function consumeRate(actor, groupJid, action, count) {
        const chk = checkRate(actor, groupJid, action, count);
        if (!chk.ok) return chk;
        const n = Math.max(1, count || 1);
        const t = now();
        for (const key of ["a|" + digitsOf(actor) + "|" + action, "g|" + String(groupJid || "") + "|" + action]) {
            const arr = windows.get(key) || [];
            arr.push({ at: t, count: n });
            windows.set(key, arr);
        }
        return chk;
    }

    // ------------------------------------------- confirm-before-mass
    const pending = new Map(); // tokenHash -> {actor, group, action, fp, exp}
    function targetsFingerprint(targets) {
        return sha256((targets || []).map(digitsOf).filter(Boolean).sort().join(","));
    }
    function needsConfirm(action, count) {
        const lim = limits[action] || FALLBACK_LIMIT;
        return (count || 1) > lim.confirmAbove;
    }
    function issueConfirm(actor, groupJid, action, targets) {
        // Prune expired first so the map cannot grow unbounded.
        const t = now();
        for (const [k, v] of pending) if (v.exp <= t) pending.delete(k);
        const token = String(crypto.randomInt(100000, 1000000)); // 6 digits, typeable
        pending.set(sha256(token), {
            actor: digitsOf(actor), group: String(groupJid || ""), action,
            fp: targetsFingerprint(targets), exp: t + confirmTtlMs,
        });
        return { token, expiresInMs: confirmTtlMs };
    }
    function verifyConfirm(token, actor, groupJid, action, targets) {
        if (!token) return { ok: false, reason: "no-token" };
        const hash = sha256(String(token).trim());
        const rec = pending.get(hash);
        if (!rec) return { ok: false, reason: "bad-token" };
        if (rec.exp <= now()) { pending.delete(hash); return { ok: false, reason: "expired-token" }; }
        const bound = rec.actor === digitsOf(actor) && rec.group === String(groupJid || "") &&
            rec.action === action && rec.fp === targetsFingerprint(targets);
        if (!bound) return { ok: false, reason: "token-mismatch" }; // not consumed: real owner can retry
        pending.delete(hash); // single-use
        return { ok: true };
    }

    // ------------------------------------------- protected targets
    // Never kick/demote/ban: the owner, the bot itself, the group creator
    // (superadmin), or the actor themselves. Peer admins are allowed by
    // WhatsApp — callers may pass blockPeerAdmins:true to also protect them
    // (recommended for kick/ban; stops admin-vs-admin purges).
    function filterProtectedTargets(meta, targets, opts2) {
        const o = opts2 || {};
        const owner = ownerDigits();
        const botDigits = digitsOf(o.botJid);
        const actorDigits = digitsOf(o.actorJid);
        const allowed = [], blocked = [];
        for (const t of targets || []) {
            const d = digitsOf(t);
            const p = meta && Array.isArray(meta.participants)
                ? meta.participants.find((x) => x.id === t || x.lid === t ||
                    (d && (digitsOf(x.id) === d || digitsOf(x.phoneNumber) === d)))
                : null;
            let why = null;
            if (owner && d === owner) why = "owner";
            else if (botDigits && d === botDigits) why = "bot";
            else if (actorDigits && d === actorDigits) why = "self";
            else if (p && p.admin === "superadmin") why = "superadmin";
            else if (o.blockPeerAdmins && p && p.admin === "admin") why = "peer-admin";
            if (why) blocked.push({ target: maskJid(t), why });
            else allowed.push(p ? p.id : t);
        }
        return { allowed, blocked };
    }

    // ------------------------------------------------------- the guard
    // One call per destructive command. Order: auth -> target cap ->
    // confirm (mass) -> rate consume -> audit. On missing confirm it
    // ISSUES a token and returns it in .confirmToken/.message for the
    // caller to show; the actor re-runs the same command + token.
    // Token is actor-bound, so showing it in-group is safe.
    async function guardDestructive(args) {
        const a = args || {};
        const action = String(a.action || "unknown");
        const groupJid = a.groupJid;
        const targets = a.targets || [];
        const count = Math.max(1, a.count || targets.length || 1);
        const actor = actorJid(a.msg, groupJid);
        const lim = limits[action] || FALLBACK_LIMIT;
        const ownerOnly = a.ownerOnly != null ? !!a.ownerOnly : !!lim.ownerOnly;
        const base = { action, actor: maskJid(actor), group: maskGroup(groupJid), count };

        const deny = (reason, message, extra) => {
            audit(Object.assign({}, base, { result: "deny", reason }));
            return Object.assign({ ok: false, reason, message }, extra || {});
        };

        const chk = await checkAdmin(a.sock, a.msg, groupJid);
        if (ownerOnly) {
            if (!chk.owner) return deny("not-owner", "⛔ This is only for Professor (the owner).");
        } else if (!chk.admin && !chk.owner) {
            return deny("not-admin", "⛔ This is only for group admins.");
        }

        if (count > lim.maxTargetsPerCall) {
            return deny("too-many-targets",
                `⛔ .${action} can target max ${lim.maxTargetsPerCall} at a time. Do it in smaller batches.`,
                { maxTargetsPerCall: lim.maxTargetsPerCall });
        }

        if (needsConfirm(action, count)) {
            const v = verifyConfirm(a.confirmToken, actor, groupJid, action, targets);
            if (!v.ok) {
                const issued = issueConfirm(actor, groupJid, action, targets);
                audit(Object.assign({}, base, { result: "confirm-required", reason: v.reason }));
                return {
                    ok: false, reason: "confirm-required", needsConfirm: true,
                    confirmToken: issued.token, expiresInMs: issued.expiresInMs,
                    message: `⚠️ .${action} will run on ${count} target(s). To confirm, send the same command again with this code at the end: ${issued.token} (valid 2 minutes, only for you).`,
                };
            }
        }

        const rate = consumeRate(actor, groupJid, action, count);
        if (!rate.ok) {
            const mins = Math.max(1, Math.ceil((rate.retryAfterMs || 0) / 60000));
            return deny(rate.reason,
                `⛔ .${action} limit reached (ban-protection). Try again in ~${mins} minute(s).`,
                { retryAfterMs: rate.retryAfterMs });
        }

        audit(Object.assign({}, base, {
            result: "allow", via: chk.owner ? "owner" : "admin",
            targets: targets.map(maskJid),
        }));
        return { ok: true, via: chk.owner ? "owner" : "admin", remaining: rate.remaining, meta: chk.meta || null };
    }

    return {
        // identity
        isOwner, isAdmin, checkAdmin, actorJid, senderCandidates,
        // rate
        checkRate, consumeRate,
        // confirm
        needsConfirm, issueConfirm, verifyConfirm,
        // targets + guard + audit
        filterProtectedTargets, guardDestructive, audit, getAuditLog,
        // exposed for tests/callers
        limits,
        _reset() { windows.clear(); pending.clear(); auditRing.length = 0; },
    };
}

// Default singleton: owner from env (PROTECT_OWNER_NUMBER / OWNER_NUMBER).
const singleton = createProtectAdmin();

module.exports = Object.assign({}, singleton, {
    createProtectAdmin,
    digitsOf, maskJid, maskGroup, sanitize, isGroupJid,
    DEFAULT_LIMITS,
});
