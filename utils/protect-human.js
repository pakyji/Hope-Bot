"use strict";
/**
 * protect-human.js — ban-protection agent 2/12: human-like delays / typing.
 *
 * Purpose: stop the bot replying in the same millisecond every time with a
 * perfectly regular cadence (a classic automation fingerprint). Replies get
 * a short "reading" pause, a `composing` presence, and a typing wait that
 * scales with reply length, all jittered so no two sends pace identically.
 *
 * Hard guarantee: the pacing this module adds NEVER blocks for more than
 * MAX_BLOCK_MS (8s), no matter what options or text length it is given.
 * (The actual sock.sendMessage network call is not timed out — aborting it
 * could cause duplicate sends on retry; only our own delays/presence are
 * capped.)
 *
 * Everything here is defensive: presence failures are swallowed, a missing
 * or broken sock never turns a reply into a crash, and the whole layer can
 * be switched off per-call ({ enabled:false }) or globally via env
 * HUMAN_DELAY=off (also 0/false/no).
 *
 * Integration (parent agent, not done here):
 *   const { humanSend } = require("./utils/protect-human");
 *   await humanSend(sock, jid, { text: reply }, { quoted: msg });
 *   // or: await humanSend(sock, jid, replyString);
 */

const MAX_BLOCK_MS = 8000; // absolute ceiling on added pacing, never exceeded

const DEFAULTS = Object.freeze({
    baseMs: 700,        // fixed "notice + start typing" time
    perCharMs: 28,      // ~35 chars/sec, a fast-but-human phone typist
    minMs: 600,         // even "ok" takes a beat
    maxMs: 6500,        // long replies cap here (still under MAX_BLOCK_MS)
    jitterRatio: 0.25,  // ±25% random spread on the computed delay
    readPauseRatio: 0.2, // fraction of the delay spent before "composing"
    presenceTimeoutMs: 1200, // presence update may never stall a send
});

const VALID_PRESENCE = new Set(["composing", "paused", "recording", "available", "unavailable"]);

function clampMs(ms, fallback) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.min(Math.round(n), MAX_BLOCK_MS);
}

function pickRandom(opts) {
    return opts && typeof opts.random === "function" ? opts.random : Math.random;
}

function envDisabled() {
    const v = String(process.env.HUMAN_DELAY || "").trim().toLowerCase();
    return v === "off" || v === "0" || v === "false" || v === "no";
}

/** Sleep, hard-capped at MAX_BLOCK_MS. Resolves with the ms actually waited. */
function sleep(ms) {
    const wait = clampMs(ms, 0);
    if (wait <= 0) return Promise.resolve(0);
    return new Promise((resolve) => setTimeout(() => resolve(wait), wait));
}

/** Pure: a jittered ms value in [minMs, maxMs], capped at MAX_BLOCK_MS. */
function jitterMs(minMs = 400, maxMs = 1500, opts = {}) {
    let lo = clampMs(minMs, 400);
    let hi = clampMs(maxMs, 1500);
    if (hi < lo) [lo, hi] = [hi, lo];
    return Math.round(lo + pickRandom(opts)() * (hi - lo));
}

/** Wait a jittered amount in [minMs, maxMs]. Resolves with ms waited. */
async function jitter(minMs = 400, maxMs = 1500, opts = {}) {
    return sleep(jitterMs(minMs, maxMs, opts));
}

/** Visible character count (emoji / surrogate pairs count once). */
function textLength(text) {
    return typeof text === "string" ? [...text].length : 0;
}

/**
 * Pure: how long a human would plausibly take to type `text`.
 * base + perChar * length, jittered ±jitterRatio, clamped to
 * [minMs, min(maxMs, MAX_BLOCK_MS)]. Exported so callers/tests can check
 * pacing without actually waiting.
 */
function typingDelayFor(text, opts = {}) {
    const baseMs = clampMs(opts.baseMs, DEFAULTS.baseMs);
    const perCharMs = Number.isFinite(Number(opts.perCharMs)) && Number(opts.perCharMs) >= 0
        ? Number(opts.perCharMs) : DEFAULTS.perCharMs;
    const minMs = clampMs(opts.minMs, DEFAULTS.minMs);
    const maxMs = Math.max(minMs, clampMs(opts.maxMs, DEFAULTS.maxMs));
    const ratio = Number.isFinite(Number(opts.jitterRatio))
        ? Math.min(Math.max(Number(opts.jitterRatio), 0), 0.9) : DEFAULTS.jitterRatio;

    const raw = baseMs + perCharMs * textLength(text);
    const spread = raw * ratio;
    const jittered = raw - spread + pickRandom(opts)() * spread * 2;
    return Math.round(Math.min(Math.max(jittered, minMs), maxMs, MAX_BLOCK_MS));
}

/**
 * Safe presence update: sock.sendPresenceUpdate(state, jid) with try/catch
 * AND a timeout race, so a hung socket can never stall a reply.
 * Never throws. Resolves true if the update completed, false otherwise.
 */
async function presence(sock, jid, state = "composing", opts = {}) {
    if (!sock || typeof sock.sendPresenceUpdate !== "function" || !jid) return false;
    if (!VALID_PRESENCE.has(state)) return false;
    const timeoutMs = Math.min(clampMs(opts.presenceTimeoutMs, DEFAULTS.presenceTimeoutMs), 3000);
    let timer;
    try {
        const done = await Promise.race([
            Promise.resolve(sock.sendPresenceUpdate(state, jid)).then(() => true),
            new Promise((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); }),
        ]);
        return done;
    } catch {
        return false; // presence is cosmetic — never fail a send over it
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Show "typing…" for `durationMs` (capped at MAX_BLOCK_MS), then clear it.
 * One composing update suffices: WhatsApp keeps the indicator up longer
 * than our 8s ceiling. Never throws. Resolves with ms waited.
 */
async function showTyping(sock, jid, durationMs, opts = {}) {
    const wait = clampMs(durationMs, 0);
    if (wait <= 0 || envDisabled() || opts.enabled === false) return 0;
    await presence(sock, jid, "composing", opts);
    try {
        return await sleep(wait);
    } finally {
        await presence(sock, jid, "paused", opts);
    }
}

function extractText(content) {
    if (typeof content === "string") return content;
    if (content && typeof content === "object") {
        if (typeof content.text === "string") return content.text;
        if (typeof content.caption === "string") return content.caption;
    }
    return "";
}

/**
 * Send a message with human pacing:
 *   1. short jittered "reading" pause (no presence yet),
 *   2. `composing` presence while "typing" for the rest of the delay,
 *   3. sock.sendMessage(jid, content, sendOptions),
 *   4. `paused` presence (always, even if the send throws).
 * Total added pacing = typingDelayFor(text) ≤ MAX_BLOCK_MS, always.
 *
 * @param {object} sock     Baileys socket (needs sendMessage; presence optional)
 * @param {string} jid      chat JID
 * @param {string|object} content  string → {text}; object passed through as-is
 * @param {object} [opts]   { quoted, sendOptions, enabled, typing (default true),
 *                            baseMs, perCharMs, minMs, maxMs, jitterRatio,
 *                            readPauseRatio, presenceTimeoutMs, random }
 * @returns whatever sock.sendMessage returns.
 * Throws only if sock/jid/content are unusable or sendMessage itself fails —
 * pacing/presence problems never throw.
 */
async function humanSend(sock, jid, content, opts = {}) {
    if (!sock || typeof sock.sendMessage !== "function") {
        throw new TypeError("humanSend: sock.sendMessage is required");
    }
    if (!jid || typeof jid !== "string") throw new TypeError("humanSend: jid is required");
    const payload = typeof content === "string" ? { text: content } : content;
    if (!payload || typeof payload !== "object") {
        throw new TypeError("humanSend: content must be a string or a message object");
    }
    const sendOptions = opts.sendOptions || (opts.quoted ? { quoted: opts.quoted } : undefined);

    if (opts.enabled === false || envDisabled()) {
        return sock.sendMessage(jid, payload, sendOptions);
    }

    const totalMs = typingDelayFor(extractText(payload), opts);
    const ratio = Number.isFinite(Number(opts.readPauseRatio))
        ? Math.min(Math.max(Number(opts.readPauseRatio), 0), 0.8) : DEFAULTS.readPauseRatio;
    const readMs = Math.round(totalMs * ratio);
    const typeMs = totalMs - readMs;
    const useTyping = opts.typing !== false;

    try {
        if (readMs > 0) await sleep(readMs);
        if (useTyping) await presence(sock, jid, "composing", opts);
        if (typeMs > 0) await sleep(typeMs);
        return await sock.sendMessage(jid, payload, sendOptions);
    } finally {
        if (useTyping) await presence(sock, jid, "paused", opts);
    }
}

module.exports = {
    MAX_BLOCK_MS,
    DEFAULTS,
    sleep,
    jitter,
    jitterMs,
    typingDelayFor,
    presence,
    showTyping,
    humanSend,
};
