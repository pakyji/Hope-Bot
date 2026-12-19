// utils/protect-content.js — GAY ban-protection: link/media caps +
// suspicious-pattern helpers (agent 9/12). PURE helpers, no I/O, no deps,
// NOT wired into index.js yet — integrator calls these before sendMessage.
//
// Why: WhatsApp ban signals are mostly volume/pattern based — identical
// bulk text to many chats, link floods, huge media, and re-forwarding
// already-forwarded chains (forwardingScore grows). These helpers let the
// caller cap/chunk/refuse BEFORE sending instead of after a restriction.
//
// Existing caps this aligns with (inspected, unchanged):
//   tools.js REEL_MAX_BYTES 16MB, antiViewOnce 16MB, docSummary 10MB,
//   ocrText image 6MB, voiceText audio 8MB, animSticker video-in 32MB /
//   sticker-out 950KB, sticker.js throttle 3s/group, index.js anti-link
//   regex + autoFeatures antiLink/autoclean/flood (>6 msgs window).
"use strict";
const crypto = require("node:crypto");

const MB = 1024 * 1024;
const DEFAULTS = Object.freeze({
    maxTextChars: 3500,        // one WA text; longer -> chunk, never one mega-msg
    maxChunks: 4,              // >4 chunks = truncate w/ notice, don't spam
    maxLinksPerMessage: 3,
    linkWindowMs: 60 * 1000,
    maxLinksPerWindow: 8,      // per sender/chat key
    bulkWindowMs: 10 * 60 * 1000,
    maxIdenticalChats: 3,      // same text to >3 distinct chats in window
    maxIdenticalRepeats: 5,    // same text >5x (any chats) in window
    maxForwardingScore: 4,     // WA shows "forwarded many times" at >=5
    maxMentions: 10,
});

// Outgoing media caps (bytes). Conservative vs WA hard limits on purpose.
const MEDIA_CAPS = Object.freeze({
    image: 16 * MB, video: 16 * MB, audio: 16 * MB, voice: 16 * MB,
    document: 10 * MB, sticker: 950 * 1024, gif: 16 * MB,
});
const MEDIA_MIME = Object.freeze({
    image: ["image/jpeg", "image/png", "image/webp"],
    video: ["video/mp4", "video/3gpp"],
    gif: ["video/mp4"],
    audio: ["audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/aac"],
    voice: ["audio/ogg"],
    sticker: ["image/webp"],
    document: null, // any except blocked ext/mime below
});
const BLOCKED_MIME = /^(application\/(x-msdownload|x-executable|x-sh|octet-stream)|text\/html)/i;
const BLOCKED_EXT = /\.(exe|bat|cmd|scr|ps1|vbs|js|jar|apk|msi|dll|sh)$/i;

// ---------- text cap / chunking ----------
function chunkText(text, opts = {}) {
    const max = Math.max(50, opts.maxChars || DEFAULTS.maxTextChars);
    const maxChunks = Math.max(1, opts.maxChunks || DEFAULTS.maxChunks);
    const s = String(text == null ? "" : text);
    if (!s) return { chunks: [], truncated: false, originalLength: 0 };
    if (s.length <= max) return { chunks: [s], truncated: false, originalLength: s.length };
    const chunks = [];
    let rest = s;
    while (rest.length > max && chunks.length < maxChunks) {
        let cut = rest.lastIndexOf("\n\n", max);
        if (cut < max * 0.5) cut = rest.lastIndexOf("\n", max);
        if (cut < max * 0.5) cut = rest.lastIndexOf(". ", max);
        if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
        if (cut < max * 0.5) cut = max; // one huge token/URL: hard split
        else cut += 1;
        chunks.push(rest.slice(0, cut).trimEnd());
        rest = rest.slice(cut).trimStart();
    }
    let truncated = false;
    if (rest.length > max) { // still over after maxChunks-? keep last slot
        truncated = true;
        const notice = "\n…[truncated]";
        if (chunks.length >= maxChunks) chunks[maxChunks - 1] =
            chunks[maxChunks - 1].slice(0, max - notice.length) + notice;
        else chunks.push(rest.slice(0, max - notice.length) + notice);
    } else if (rest) chunks.push(rest);
    return { chunks: chunks.filter(Boolean), truncated, originalLength: s.length };
}
function capText(text, opts = {}) {
    const max = Math.max(50, opts.maxChars || DEFAULTS.maxTextChars);
    const s = String(text == null ? "" : text);
    if (s.length <= max) return { ok: true, text: s, truncated: false, originalLength: s.length };
    const notice = opts.notice || "\n…[truncated]";
    return { ok: false, text: s.slice(0, max - notice.length) + notice, truncated: true, originalLength: s.length };
}

// ---------- links ----------
const LINK_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|chat\.whatsapp\.com\/[A-Za-z0-9]+)/gi;
function extractLinks(text) {
    return String(text || "").match(LINK_RE) || [];
}
function linkHosts(text) {
    return extractLinks(text).map((u) => {
        try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.toLowerCase(); }
        catch (_e) { return ""; }
    }).filter(Boolean);
}
// Stateful per-key link flood: record() returns verdict for THIS message.
class LinkFloodTracker {
    constructor(opts = {}) {
        this.windowMs = opts.windowMs || DEFAULTS.linkWindowMs;
        this.maxPerWindow = opts.maxPerWindow || DEFAULTS.maxLinksPerWindow;
        this.maxPerMessage = opts.maxPerMessage || DEFAULTS.maxLinksPerMessage;
        this.maxKeys = opts.maxKeys || 1000;
        this.hits = new Map(); // key -> [{t,n}]
    }
    record(key, text, now = Date.now()) {
        const n = extractLinks(text).length;
        const arr = (this.hits.get(key) || []).filter((h) => now - h.t < this.windowMs);
        if (n) arr.push({ t: now, n });
        if (arr.length || this.hits.has(key)) this.hits.set(key, arr);
        if (this.hits.size > this.maxKeys) this.hits.delete(this.hits.keys().next().value);
        const windowLinks = arr.reduce((a, h) => a + h.n, 0);
        const reasons = [];
        if (n > this.maxPerMessage) reasons.push(`links-per-message:${n}>${this.maxPerMessage}`);
        if (windowLinks > this.maxPerWindow) reasons.push(`link-flood:${windowLinks}/${this.windowMs}ms>${this.maxPerWindow}`);
        return { ok: !reasons.length, links: n, windowLinks, hosts: linkHosts(text), reasons };
    }
    reset(key) { if (key) this.hits.delete(key); else this.hits.clear(); }
}

// ---------- media cap ----------
function mediaKind(m = {}) {
    if (m.kind && MEDIA_CAPS[m.kind]) return m.kind;
    const mime = String(m.mimetype || m.mimeType || "").toLowerCase();
    if (m.ptt || m.voice) return "voice";
    if (mime.startsWith("image/webp") && m.sticker) return "sticker";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return m.gifPlayback ? "gif" : "video";
    if (mime.startsWith("audio/")) return "audio";
    if (m.image) return "image"; if (m.video) return "video";
    if (m.audio) return "audio"; if (m.sticker) return "sticker";
    if (m.document) return "document";
    return "document";
}
function mediaSize(m = {}) {
    const v = m.sizeBytes ?? m.fileLength ?? m.size ??
        (Buffer.isBuffer(m.buffer) ? m.buffer.length : undefined) ??
        (Buffer.isBuffer(m.image) ? m.image.length : undefined) ??
        (Buffer.isBuffer(m.video) ? m.video.length : undefined) ??
        (Buffer.isBuffer(m.audio) ? m.audio.length : undefined) ??
        (Buffer.isBuffer(m.document) ? m.document.length : undefined) ??
        (Buffer.isBuffer(m.sticker) ? m.sticker.length : undefined);
    const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null;
}
// checkMedia({kind|mimetype, sizeBytes|fileLength|buffer|<kind>:Buffer, fileName})
function checkMedia(m = {}, opts = {}) {
    const kind = mediaKind(m);
    const limit = (opts.caps && opts.caps[kind]) || MEDIA_CAPS[kind];
    const size = mediaSize(m);
    const mime = String(m.mimetype || m.mimeType || "").toLowerCase().split(";")[0].trim();
    const reasons = [];
    if (size === null && !opts.allowUnknownSize) reasons.push("media-size-unknown");
    if (size !== null && size === 0) reasons.push("media-empty");
    if (size !== null && size > limit) reasons.push(`media-too-big:${kind}:${size}>${limit}`);
    if (mime && BLOCKED_MIME.test(mime)) reasons.push(`media-blocked-mime:${mime}`);
    else if (mime && MEDIA_MIME[kind] && !MEDIA_MIME[kind].includes(mime))
        reasons.push(`media-type-not-allowed:${kind}:${mime}`);
    if (m.fileName && BLOCKED_EXT.test(String(m.fileName))) reasons.push("media-blocked-extension");
    return { ok: !reasons.length, kind, size, limit, mimetype: mime || null, reasons };
}

// ---------- identical bulk ----------
function normalizeText(text) {
    return String(text || "").toLowerCase().replace(/https?:\/\/\S+/g, "<link>")
        .replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
}
function contentHash(text) {
    return crypto.createHash("sha256").update(normalizeText(text)).digest("hex").slice(0, 16);
}
class BulkDetector {
    constructor(opts = {}) {
        this.windowMs = opts.windowMs || DEFAULTS.bulkWindowMs;
        this.maxChats = opts.maxChats || DEFAULTS.maxIdenticalChats;
        this.maxRepeats = opts.maxRepeats || DEFAULTS.maxIdenticalRepeats;
        this.minLength = opts.minLength ?? 12; // "ok"/"hi" repeats are normal
        this.maxKeys = opts.maxKeys || 1000;
        this.seen = new Map(); // hash -> [{t,jid}]
    }
    record(jid, text, now = Date.now()) {
        const norm = normalizeText(text);
        if (norm.length < this.minLength)
            return { ok: true, hash: null, repeats: 0, distinctChats: 0, reasons: [] };
        const hash = contentHash(text);
        const arr = (this.seen.get(hash) || []).filter((h) => now - h.t < this.windowMs);
        arr.push({ t: now, jid: String(jid || "?") });
        this.seen.set(hash, arr);
        if (this.seen.size > this.maxKeys) this.seen.delete(this.seen.keys().next().value);
        const distinctChats = new Set(arr.map((h) => h.jid)).size;
        const reasons = [];
        if (distinctChats > this.maxChats) reasons.push(`identical-bulk-chats:${distinctChats}>${this.maxChats}`);
        if (arr.length > this.maxRepeats) reasons.push(`identical-bulk-repeats:${arr.length}>${this.maxRepeats}`);
        return { ok: !reasons.length, hash, repeats: arr.length, distinctChats, reasons };
    }
    reset() { this.seen.clear(); }
}

// ---------- forwarding chains ----------
function contextInfoOf(msg) {
    const m = (msg && (msg.message || msg)) || {};
    for (const k of Object.keys(m)) {
        const ci = m[k] && m[k].contextInfo;
        if (ci) return ci;
    }
    return (msg && msg.contextInfo) || {};
}
function forwardingInfo(msg) {
    const ci = contextInfoOf(msg);
    const score = Number(ci.forwardingScore || 0);
    return { isForwarded: !!ci.isForwarded || score > 0, forwardingScore: score };
}
// true = do NOT re-send/forward this as-is (chain too long = ban/spam signal)
function shouldAvoidForward(msg, opts = {}) {
    const max = opts.maxForwardingScore ?? DEFAULTS.maxForwardingScore;
    const f = forwardingInfo(msg);
    return { avoid: f.forwardingScore > max, ...f, maxForwardingScore: max,
             reason: f.forwardingScore > max ? `forwarding-chain:${f.forwardingScore}>${max}` : null };
}
// Deep-clone outgoing content with forwarding markers removed, so a legit
// repost (anti-delete/channel) is a fresh message, not a longer chain.
function stripForwarding(content) {
    if (!content || typeof content !== "object") return content;
    const clone = Array.isArray(content) ? content.map(stripForwarding) : { ...content };
    for (const k of Object.keys(clone)) {
        if (k === "isForwarded" || k === "forwardingScore") delete clone[k];
        else if (clone[k] && typeof clone[k] === "object" && !Buffer.isBuffer(clone[k]))
            clone[k] = stripForwarding(clone[k]);
    }
    return clone;
}

// ---------- suspicious patterns (score, not auto-ban) ----------
const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "rb.gy", "cutt.ly", "shorturl.at", "is.gd"]);
function suspiciousPatterns(text, opts = {}) {
    const s = String(text || "");
    const flags = [];
    const links = extractLinks(s), hosts = linkHosts(s);
    if (links.length > (opts.maxLinksPerMessage || DEFAULTS.maxLinksPerMessage)) flags.push("many-links");
    if (hosts.some((h) => SHORTENERS.has(h))) flags.push("url-shortener");
    if (/chat\.whatsapp\.com\//i.test(s)) flags.push("group-invite-link");
    if (new Set(hosts).size >= 3) flags.push("many-link-hosts");
    const mentions = (s.match(/@\d{6,}/g) || []).length + ((opts.mentionedJid || []).length);
    if (mentions > (opts.maxMentions || DEFAULTS.maxMentions)) flags.push("mention-flood");
    if (/(.)\1{19,}/.test(s)) flags.push("repeated-char-flood");
    if (/[\u200b-\u200f\ufeff]{3,}/.test(s)) flags.push("zero-width-stuffing");
    const letters = s.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 40 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.85) flags.push("all-caps-shouting");
    if (s.length > DEFAULTS.maxTextChars) flags.push("oversized-text");
    return { suspicious: flags.length > 0, score: flags.length, flags, links: links.length, hosts, mentions };
}

// ---------- combined outgoing guard ----------
// guardOutgoing({jid,text,media,msg}, {linkTracker,bulkDetector,...})
// -> {ok, reasons, chunks|null, media, links, bulk, forward, patterns}
// Caller: if !ok, refuse/delay; else send chunks (not raw text) sequentially
// with normal pacing (other agents own rate limiting).
function guardOutgoing(input = {}, opts = {}) {
    const reasons = [];
    let chunks = null, media = null, links = null, bulk = null, forward = null, patterns = null;
    if (input.text != null && String(input.text)) {
        const c = chunkText(input.text, opts);
        chunks = c.chunks; if (c.truncated) reasons.push("text-truncated-to-cap");
        patterns = suspiciousPatterns(input.text, opts);
        if (patterns.flags.includes("many-links")) reasons.push("many-links");
        if (opts.linkTracker) { links = opts.linkTracker.record(input.jid, input.text, opts.now); reasons.push(...links.reasons); }
        if (opts.bulkDetector) { bulk = opts.bulkDetector.record(input.jid, input.text, opts.now); reasons.push(...bulk.reasons); }
    }
    if (input.media) { media = checkMedia(input.media, opts); reasons.push(...media.reasons); }
    if (input.msg) { forward = shouldAvoidForward(input.msg, opts); if (forward.avoid) reasons.push(forward.reason); }
    // Truncation alone is a cap applied, not a refusal.
    const hard = reasons.filter((r) => r !== "text-truncated-to-cap");
    return { ok: !hard.length, reasons, chunks, media, links, bulk, forward, patterns };
}

module.exports = {
    DEFAULTS, MEDIA_CAPS, chunkText, capText, extractLinks, linkHosts,
    LinkFloodTracker, checkMedia, mediaKind, mediaSize,
    normalizeText, contentHash, BulkDetector,
    forwardingInfo, shouldAvoidForward, stripForwarding,
    suspiciousPatterns, guardOutgoing,
};
