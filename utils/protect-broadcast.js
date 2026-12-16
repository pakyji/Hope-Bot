// protect-broadcast.js — ban-protection limits for .tagall / .hidetag / .broadcast
// Agent 4/12. Standalone, zero dependencies, in-memory only (a restart resets
// counters — persist via bigPack state later if a hard daily cap is required).
//
// Current state this guards (inspected 2026-12-16, read-only):
//   commands/tagall.js    — NO auth, NO cooldown, mentions EVERY participant
//                           in one message. Anyone in the group can spam it.
//   commands/hidetag.js   — admin-only (bigPack.requireAdmin), but no
//                           cooldown / mention cap / chunking.
//   commands/broadcast.js — owner-only (bigPack.requireOwner), max 50 groups,
//                           fixed 700ms delay, 2000 chars. No frequency or
//                           daily cap: owner can re-run it back-to-back.
//
// This module does NOT send anything. Callers check/acquire, then send using
// the returned plan (chunks / targets / delays), then record/release.
//
// Usage (tagall):
//   const P = require("../utils/protect-broadcast");
//   const gate = P.tryAcquireTagall(sender);          // sender = group JID
//   if (!gate.allowed) return reply(P.denialMessage(gate));
//   const plan = P.chunkMentions(participants);       // {chunks,total,truncated}
//   for (const chunk of plan.chunks) {
//     await sock.sendMessage(sender, { text, mentions: chunk }, { quoted: msg });
//     await P.sleep(P.nextChunkDelayMs());
//   }
//
// Usage (broadcast) — keep the existing bigPack.requireOwner check, or:
//   if (!(await P.isBroadcastOwner(msg, { isOwner: () => B.isOwner(sock, msg) }))) return;
//   const plan = P.planBroadcast(groups);             // caps by run + daily left
//   const gate = P.tryAcquireBroadcast(plan.targets.length);
//   if (!gate.allowed) return reply(P.denialMessage(gate));
//   ... send to plan.targets, await P.sleep(P.nextBroadcastDelayMs(i)) between ...
//   if (failed) P.releaseBroadcast(failed);           // refund unsent quota
"use strict";

const DEFAULTS = Object.freeze({
    // --- tagall / hidetag (per group) ---
    tagallCooldownMs: 10 * 60 * 1000,   // min gap between tagalls in one group
    tagallMaxPerHourPerGroup: 3,
    tagallMaxPerDayPerGroup: 10,
    maxMentionsPerMessage: 50,          // chunk size for one sendMessage
    maxMentionsPerTagall: 200,          // total cap; excess is truncated+reported
    chunkDelayBaseMs: 1500,             // pause between mention chunks
    chunkDelayJitterMs: 1000,
    maxTrackedGroups: 500,              // memory bound (oldest evicted)
    // --- broadcast (global, owner-only) ---
    broadcastMaxGroupsPerRun: 20,       // down from broadcast.js's 50
    broadcastCooldownMs: 30 * 60 * 1000,// min gap between broadcast runs
    broadcastMaxRunsPerDay: 3,
    broadcastMaxMessagesPerDay: 60,     // group-messages/day across all runs
    broadcastDelayBaseMs: 3000,         // pause between groups (was fixed 700)
    broadcastDelayJitterMs: 2000,
    timeZone: "Europe/Rome",            // day boundary for daily caps
});

// Config/env can tighten limits but never loosen past these ceilings.
const HARD_LIMITS = Object.freeze({
    tagallMaxPerHourPerGroup: 6,
    tagallMaxPerDayPerGroup: 20,
    maxMentionsPerMessage: 100,
    maxMentionsPerTagall: 500,
    broadcastMaxGroupsPerRun: 50,
    broadcastMaxRunsPerDay: 10,
    broadcastMaxMessagesPerDay: 200,
});
const HARD_FLOORS = Object.freeze({     // minimum delays/cooldowns, ms
    tagallCooldownMs: 60 * 1000,
    broadcastCooldownMs: 5 * 60 * 1000,
    chunkDelayBaseMs: 500,
    broadcastDelayBaseMs: 1000,
});

const HOUR = 3600 * 1000, DAY = 24 * HOUR;
const digits = (j) => String(j || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const isGroupJid = (j) => typeof j === "string" && j.endsWith("@g.us") && digits(j).length >= 5;
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms | 0)));

function clampConfig(opts) {
    const cfg = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) {
        if (opts && opts[k] !== undefined) cfg[k] = opts[k];
    }
    for (const [k, max] of Object.entries(HARD_LIMITS)) {
        cfg[k] = Math.min(Math.max(1, Math.floor(Number(cfg[k]) || DEFAULTS[k])), max);
    }
    for (const [k, min] of Object.entries(HARD_FLOORS)) {
        cfg[k] = Math.max(min, Math.floor(Number(cfg[k]) || DEFAULTS[k]));
    }
    for (const k of ["chunkDelayJitterMs", "broadcastDelayJitterMs", "maxTrackedGroups"]) {
        cfg[k] = Math.max(0, Math.floor(Number(cfg[k]) || 0));
    }
    if (cfg.maxMentionsPerMessage > cfg.maxMentionsPerTagall) {
        cfg.maxMentionsPerMessage = cfg.maxMentionsPerTagall;
    }
    return cfg;
}

function configFromEnv(env) {
    const e = env || process.env, out = {};
    const map = {
        PROTECT_TAGALL_COOLDOWN_MS: "tagallCooldownMs",
        PROTECT_TAGALL_MAX_PER_HOUR: "tagallMaxPerHourPerGroup",
        PROTECT_TAGALL_MAX_PER_DAY: "tagallMaxPerDayPerGroup",
        PROTECT_MAX_MENTIONS_PER_MESSAGE: "maxMentionsPerMessage",
        PROTECT_MAX_MENTIONS_PER_TAGALL: "maxMentionsPerTagall",
        PROTECT_BROADCAST_MAX_GROUPS: "broadcastMaxGroupsPerRun",
        PROTECT_BROADCAST_COOLDOWN_MS: "broadcastCooldownMs",
        PROTECT_BROADCAST_MAX_RUNS_PER_DAY: "broadcastMaxRunsPerDay",
        PROTECT_BROADCAST_MAX_MESSAGES_PER_DAY: "broadcastMaxMessagesPerDay",
        PROTECT_BROADCAST_DELAY_MS: "broadcastDelayBaseMs",
    };
    for (const [envKey, cfgKey] of Object.entries(map)) {
        const n = Number(e[envKey]);
        if (e[envKey] !== undefined && Number.isFinite(n) && n > 0) out[cfgKey] = n;
    }
    return out;
}

function dayKey(nowMs, timeZone) {
    try {
        return new Intl.DateTimeFormat("en-CA", {
            timeZone: timeZone || DEFAULTS.timeZone,
            year: "numeric", month: "2-digit", day: "2-digit",
        }).format(new Date(nowMs));
    } catch (e) {
        return new Date(nowMs).toISOString().slice(0, 10);
    }
}

// --- owner check -------------------------------------------------------------
// Fail-closed: true only if an injected isOwner() says so, or the sender's
// digits match an explicitly configured owner list (opts.ownerNumbers, else
// env OWNER_NUMBERS / CLEAR_NUMBERS). No number is hardcoded here on purpose:
// broadcast.js already has bigPack.requireOwner — pass that in (see header).
// msg.key.fromMe is NOT trusted by default (opts.allowFromMe to change).
async function isBroadcastOwner(msg, opts) {
    const o = opts || {};
    try {
        if (typeof o.isOwner === "function") return !!(await o.isOwner(msg));
        const key = (msg && msg.key) || {};
        if (o.allowFromMe && key.fromMe) return true;
        let owners = o.ownerNumbers;
        if (!owners) {
            const env = o.env || process.env;
            owners = String(env.OWNER_NUMBERS || env.CLEAR_NUMBERS || "").split(",");
        }
        const allowed = new Set([].concat(owners).map((x) => String(x).replace(/\D/g, "")).filter(Boolean));
        if (!allowed.size) return false; // nothing configured -> nobody
        // Group JID itself must never match; only person candidates count.
        for (const cand of [key.participant, key.participantAlt, key.remoteJidAlt, key.remoteJid]) {
            if (!cand || String(cand).endsWith("@g.us")) continue;
            if (allowed.has(digits(cand))) return true;
        }
        return false;
    } catch (e) { return false; }
}

// --- mention chunking --------------------------------------------------------
// Keeps @s.whatsapp.net and @lid ids, drops groups/broadcast/newsletter and
// duplicates, caps the total, splits into <=maxMentionsPerMessage chunks.
function chunkMentions(participants, cfg) {
    const c = clampConfig(cfg || {});
    const seen = new Set(), clean = [];
    for (const p of participants || []) {
        const jid = typeof p === "string" ? p : (p && (p.id || p.jid));
        if (!jid || typeof jid !== "string") continue;
        if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) continue;
        const key = jid.endsWith("@lid") ? jid : digits(jid);
        if (!key || seen.has(key)) continue;
        seen.add(key); clean.push(jid);
    }
    const kept = clean.slice(0, c.maxMentionsPerTagall);
    const chunks = [];
    for (let i = 0; i < kept.length; i += c.maxMentionsPerMessage) {
        chunks.push(kept.slice(i, i + c.maxMentionsPerMessage));
    }
    return {
        chunks,
        total: kept.length,
        truncated: clean.length - kept.length,
        invalid: (participants || []).length - clean.length,
        maxPerMessage: c.maxMentionsPerMessage,
        maxTotal: c.maxMentionsPerTagall,
    };
}

// --- limiter factory (own state; default singleton exported below) -----------
function createProtectBroadcast(options) {
    const opts = options || {};
    const cfg = clampConfig({ ...(opts.fromEnv ? configFromEnv(opts.env) : {}), ...opts });
    const nowFn = typeof opts.now === "function" ? opts.now : () => Date.now();
    const rand = typeof opts.random === "function" ? opts.random : Math.random;
    const at = (o) => (o && Number.isFinite(o.now) ? o.now : nowFn());

    const tagallByGroup = new Map(); // groupJid -> [timestamps], oldest first
    let bcast = { day: null, runs: 0, messages: 0, lastAt: 0 };

    function rollDay(now) {
        const d = dayKey(now, cfg.timeZone);
        if (bcast.day !== d) bcast = { day: d, runs: 0, messages: 0, lastAt: bcast.lastAt };
        return d;
    }
    function pruneTagall(groupJid, now) {
        let times = tagallByGroup.get(groupJid) || [];
        times = times.filter((t) => now - t < DAY);
        if (times.length) { tagallByGroup.delete(groupJid); tagallByGroup.set(groupJid, times); }
        else tagallByGroup.delete(groupJid);
        while (tagallByGroup.size > cfg.maxTrackedGroups) {
            tagallByGroup.delete(tagallByGroup.keys().next().value); // evict oldest
        }
        return times;
    }

    // Non-mutating check. reason: ok|invalid-group|cooldown|hourly-cap|daily-cap
    function checkTagall(groupJid, o) {
        const now = at(o);
        if (!isGroupJid(groupJid)) return { allowed: false, reason: "invalid-group", retryAfterMs: 0 };
        const times = pruneTagall(groupJid, now);
        const last = times[times.length - 1] || 0;
        const inHour = times.filter((t) => now - t < HOUR);
        const base = {
            usedLastHour: inHour.length, usedToday: times.length,
            maxPerHour: cfg.tagallMaxPerHourPerGroup, maxPerDay: cfg.tagallMaxPerDayPerGroup,
        };
        if (times.length >= cfg.tagallMaxPerDayPerGroup) {
            return { ...base, allowed: false, reason: "daily-cap", retryAfterMs: Math.max(0, times[0] + DAY - now) };
        }
        if (inHour.length >= cfg.tagallMaxPerHourPerGroup) {
            return { ...base, allowed: false, reason: "hourly-cap", retryAfterMs: Math.max(0, inHour[0] + HOUR - now) };
        }
        if (last && now - last < cfg.tagallCooldownMs) {
            return { ...base, allowed: false, reason: "cooldown", retryAfterMs: cfg.tagallCooldownMs - (now - last) };
        }
        return { ...base, allowed: true, reason: "ok", retryAfterMs: 0 };
    }
    // Atomic check+record: call once, right before sending.
    function tryAcquireTagall(groupJid, o) {
        const gate = checkTagall(groupJid, o);
        if (!gate.allowed) return gate;
        const now = at(o);
        const times = pruneTagall(groupJid, now);
        times.push(now); tagallByGroup.set(groupJid, times);
        return { ...gate, usedLastHour: gate.usedLastHour + 1, usedToday: gate.usedToday + 1 };
    }

    function broadcastStatus(o) {
        const now = at(o); rollDay(now);
        return {
            day: bcast.day, runsToday: bcast.runs, messagesToday: bcast.messages,
            maxRunsPerDay: cfg.broadcastMaxRunsPerDay,
            maxMessagesPerDay: cfg.broadcastMaxMessagesPerDay,
            maxGroupsPerRun: cfg.broadcastMaxGroupsPerRun,
            runsLeftToday: Math.max(0, cfg.broadcastMaxRunsPerDay - bcast.runs),
            messagesLeftToday: Math.max(0, cfg.broadcastMaxMessagesPerDay - bcast.messages),
            cooldownLeftMs: bcast.lastAt ? Math.max(0, cfg.broadcastCooldownMs - (now - bcast.lastAt)) : 0,
        };
    }
    // Non-mutating check for a run of `groupCount` groups.
    // reason: ok|invalid-count|cooldown|daily-run-cap|daily-message-cap|too-many-groups
    function checkBroadcast(groupCount, o) {
        const st = broadcastStatus(o);
        const n = Math.floor(Number(groupCount));
        if (!Number.isFinite(n) || n < 1) return { ...st, allowed: false, reason: "invalid-count", retryAfterMs: 0 };
        if (n > cfg.broadcastMaxGroupsPerRun) return { ...st, allowed: false, reason: "too-many-groups", retryAfterMs: 0 };
        if (st.runsLeftToday < 1) return { ...st, allowed: false, reason: "daily-run-cap", retryAfterMs: 0 };
        if (n > st.messagesLeftToday) return { ...st, allowed: false, reason: "daily-message-cap", retryAfterMs: 0 };
        if (st.cooldownLeftMs > 0) return { ...st, allowed: false, reason: "cooldown", retryAfterMs: st.cooldownLeftMs };
        return { ...st, allowed: true, reason: "ok", retryAfterMs: 0 };
    }
    // Atomic check+reserve (1 run + n messages). Refund failures afterwards
    // with releaseBroadcast(failedCount) — the run itself is never refunded.
    function tryAcquireBroadcast(groupCount, o) {
        const gate = checkBroadcast(groupCount, o);
        if (!gate.allowed) return gate;
        bcast.runs += 1; bcast.messages += Math.floor(Number(groupCount)); bcast.lastAt = at(o);
        return { ...gate, ...broadcastStatus(o), allowed: true, reason: "ok", retryAfterMs: 0 };
    }
    function releaseBroadcast(count, o) {
        rollDay(at(o));
        const n = Math.max(0, Math.floor(Number(count) || 0));
        bcast.messages = Math.max(0, bcast.messages - n);
        return broadcastStatus(o);
    }
    // Dedupe/filter group JIDs and cap by per-run AND remaining daily quota.
    function planBroadcast(groups, o) {
        const st = broadcastStatus(o);
        const seen = new Set(), clean = [];
        for (const g of groups || []) {
            if (!isGroupJid(g) || seen.has(g)) continue;
            seen.add(g); clean.push(g);
        }
        const cap = Math.min(cfg.broadcastMaxGroupsPerRun, st.messagesLeftToday, st.runsLeftToday > 0 ? Infinity : 0);
        const targets = clean.slice(0, Math.max(0, cap));
        return {
            targets, totalGroups: clean.length, skipped: clean.length - targets.length,
            capPerRun: cfg.broadcastMaxGroupsPerRun, messagesLeftToday: st.messagesLeftToday,
            runsLeftToday: st.runsLeftToday, cooldownLeftMs: st.cooldownLeftMs,
        };
    }

    const jitter = (base, spread) => Math.round(base + Math.min(1, Math.max(0, rand())) * spread);
    return {
        config: Object.freeze({ ...cfg }),
        checkTagall, tryAcquireTagall,
        checkBroadcast, tryAcquireBroadcast, releaseBroadcast, planBroadcast, broadcastStatus,
        chunkMentions: (participants, o) => chunkMentions(participants, { ...cfg, ...(o || {}) }),
        isBroadcastOwner: (msg, o) => isBroadcastOwner(msg, o),
        nextChunkDelayMs: () => jitter(cfg.chunkDelayBaseMs, cfg.chunkDelayJitterMs),
        // Slightly longer pause every 10 groups — bursts look automated.
        nextBroadcastDelayMs: (index) =>
            jitter(cfg.broadcastDelayBaseMs, cfg.broadcastDelayJitterMs) +
            (index > 0 && index % 10 === 0 ? cfg.broadcastDelayBaseMs : 0),
        sleep, denialMessage,
        _reset() { tagallByGroup.clear(); bcast = { day: null, runs: 0, messages: 0, lastAt: 0 }; },
    };
}

function fmtWait(ms) {
    const s = Math.ceil(Math.max(0, ms) / 1000);
    if (s < 60) return `${s} second`;
    if (s < 3600) return `${Math.ceil(s / 60)} minute`;
    return `${(s / 3600).toFixed(1)} hours`;
}
function denialMessage(gate) {
    const g = gate || {}, wait = g.retryAfterMs ? ` Try again in ${fmtWait(g.retryAfterMs)}.` : "";
    switch (g.reason) {
        case "cooldown": return `⏳ Wait a bit, there is a limit to avoid spam/bans.${wait}`;
        case "hourly-cap": return `⏳ This group's tag limit for this hour (${g.maxPerHour}) is used up.${wait}`;
        case "daily-cap": return `⏳ This group's tag limit for today (${g.maxPerDay}) is used up.${wait}`;
        case "daily-run-cap": return `⏳ Today's broadcasts are used up (${g.maxRunsPerDay}/day). Try tomorrow.`;
        case "daily-message-cap": return `⏳ Today's broadcast message limit (${g.maxMessagesPerDay}) is used up. Try tomorrow.`;
        case "too-many-groups": return `❌ Max ${g.maxGroupsPerRun} groups allowed in one broadcast.`;
        case "invalid-group": return "This command only works in a group.";
        default: return `⏳ Not allowed right now.${wait}`;
    }
}

const singleton = createProtectBroadcast({ fromEnv: true });
module.exports = {
    ...singleton,
    createProtectBroadcast, chunkMentions, isBroadcastOwner, denialMessage,
    configFromEnv, dayKey, isGroupJid, sleep, DEFAULTS, HARD_LIMITS, HARD_FLOORS,
};
