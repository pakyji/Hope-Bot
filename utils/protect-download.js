// protect-download.js — ban-protection limits for reel/media downloads.
//
// WHY: downloadReel() in tools.js caps size at 16MB and yt-dlp has a
// timeout, but there is NO concurrency limit: every link (command or
// auto-reel) spawns yt-dlp immediately. A burst of links = many parallel
// yt-dlp processes + a burst of WhatsApp media sends, which is exactly
// the pattern that gets numbers rate-limited/banned and the host OOM'd.
// This module is a drop-in gate to wrap around a download call:
//
//   const { runDownload, assertAllowedUrl, enforceFileSize } =
//       require("./utils/protect-download");
//   assertAllowedUrl(url);
//   const out = await runDownload(senderJid, () => downloadReel(url));
//   enforceFileSize(out.path, { deleteOnTooBig: true });
//
// NOT wired in yet — integration is a separate, approved step.
// No dependencies. CommonJS, Node >= 20 (matches package.json engines).
"use strict";

const fs = require("fs");

// WhatsApp video limit used across tools.js (REEL_MAX_BYTES, tools.js:518).
const MAX_BYTES = 16 * 1024 * 1024;

const DEFAULTS = Object.freeze({
    maxConcurrent: 2,        // global parallel downloads
    perUserConcurrent: 1,    // one user cannot hog both slots
    maxQueue: 10,            // total waiting jobs before rejecting
    maxPerUserQueue: 2,      // waiting jobs per user
    queueTimeoutMs: 60_000,  // max wait in queue
    // downloadReel's yt-dlp step alone allows 300s (tools.js:831) and the
    // ffmpeg shrink up to 600s, so the default must not cut it short.
    timeoutMs: 300_000,
});

function makeError(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
}

// ---------------------------------------------------------------------------
// URL allowlist
// ---------------------------------------------------------------------------
// Mirrors the hosts REEL_URL_RE in tools.js:507 actually supports, so using
// this as a gate does not break existing links. Adult hosts that the regex
// also accepts are kept OUT of the default list (sending adult media is a
// WhatsApp ban risk) — pass { includeAdult: true } only by explicit choice.
const ALLOWED_HOSTS = Object.freeze([
    "instagram.com",
    "facebook.com",
    "fb.watch",
    "youtube.com",
    "youtu.be",
    "tiktok.com", // covers vm.tiktok.com / vt.tiktok.com via suffix rule
    "x.com",
    "twitter.com",
    "open.spotify.com",
]);
const ADULT_HOSTS = Object.freeze([
    "xhamster.com", "xnxx.com", "pornhub.com", "xvideos.com",
    "redtube.com", "youporn.com", "spankbang.com",
]);

function hostMatches(host, allowed) {
    // Exact or true subdomain only: "www.instagram.com" ok,
    // "instagram.com.evil.com" and "evilinstagram.com" not ok.
    return host === allowed || host.endsWith("." + allowed);
}

/** Returns { ok, host, reason } — never throws. */
function checkUrl(rawUrl, opts = {}) {
    let u;
    try { u = new URL(String(rawUrl || "").trim()); }
    catch { return { ok: false, host: null, reason: "not a valid URL" }; }
    if (u.protocol !== "http:" && u.protocol !== "https:")
        return { ok: false, host: u.hostname || null, reason: "only http/https allowed" };
    if (u.username || u.password)
        return { ok: false, host: u.hostname, reason: "credentials in URL not allowed" };
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (!host || host === "localhost" || /^[\d.]+$/.test(host) || host.includes(":"))
        return { ok: false, host: host || null, reason: "IP/local hosts not allowed" };
    const list = opts.includeAdult ? [...ALLOWED_HOSTS, ...ADULT_HOSTS] : ALLOWED_HOSTS;
    // open.spotify.com is listed exactly; bare spotify.com is not a track link.
    if (!list.some((a) => hostMatches(host, a)))
        return { ok: false, host, reason: "host not in allowlist" };
    return { ok: true, host, reason: null };
}

function isAllowedUrl(rawUrl, opts) { return checkUrl(rawUrl, opts).ok; }

/** Throws Error with code URL_NOT_ALLOWED when the URL is not allowed. */
function assertAllowedUrl(rawUrl, opts) {
    const r = checkUrl(rawUrl, opts);
    if (!r.ok) throw makeError("URL_NOT_ALLOWED", `download URL not allowed: ${r.reason}`);
    return r.host;
}

// ---------------------------------------------------------------------------
// Size cap (16MB) enforcement
// ---------------------------------------------------------------------------
function sizeOf(input) {
    if (typeof input === "number") return input;
    if (Buffer.isBuffer(input) || input instanceof Uint8Array) return input.byteLength;
    if (typeof input === "string") return fs.statSync(input).size; // file path
    if (input && typeof input.size === "number") return input.size;
    throw makeError("SIZE_UNKNOWN", "cannot determine download size");
}

/** Returns { ok, size, maxBytes } — never throws for an oversize input. */
function checkSize(input, maxBytes = MAX_BYTES) {
    const size = sizeOf(input);
    return { ok: size <= maxBytes, size, maxBytes };
}

/**
 * Throws when over the cap. Message intentionally contains "too big" so
 * commands/reel.js's existing /too big/ reply branch keeps working.
 */
function assertSize(input, maxBytes = MAX_BYTES) {
    const r = checkSize(input, maxBytes);
    if (!r.ok) throw makeError("TOO_BIG", "reel too big (over 16MB)");
    return r.size;
}

/** assertSize for a file path; optionally deletes the oversize file. */
function enforceFileSize(filePath, opts = {}) {
    try {
        return assertSize(filePath, opts.maxBytes || MAX_BYTES);
    } catch (e) {
        if (e.code === "TOO_BIG" && opts.deleteOnTooBig) {
            try { fs.unlinkSync(filePath); } catch { /* already gone */ }
        }
        throw e;
    }
}

/** Reject early from a fetch/axios Content-Length header, if present. */
function assertContentLength(headers, maxBytes = MAX_BYTES) {
    const raw = headers && (typeof headers.get === "function"
        ? headers.get("content-length")
        : headers["content-length"] || headers["Content-Length"]);
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) assertSize(n, maxBytes);
    return Number.isFinite(n) && n > 0 ? n : null; // null = unknown, check after
}

// ---------------------------------------------------------------------------
// Timeout
// ---------------------------------------------------------------------------
/**
 * Race fn({ signal }) against a timeout. On timeout the caller rejects
 * with code DOWNLOAD_TIMEOUT and the AbortSignal fires so cooperative
 * work (fetch, execFile with signal) can actually stop.
 */
function withTimeout(fn, timeoutMs = DEFAULTS.timeoutMs, label = "download") {
    const ctrl = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            ctrl.abort();
            reject(makeError("DOWNLOAD_TIMEOUT", `${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
    });
    return Promise.race([
        Promise.resolve().then(() => fn({ signal: ctrl.signal })),
        timeout,
    ]).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// Concurrency cap + per-user queue
// ---------------------------------------------------------------------------
class DownloadLimiter {
    constructor(opts = {}) {
        this.cfg = { ...DEFAULTS, ...opts };
        this.active = 0;
        this.activeByUser = new Map();
        this.queue = []; // FIFO of waiting jobs
        this.completed = 0;
        this.rejected = 0;
        this.timedOut = 0;
    }

    _userActive(userId) { return this.activeByUser.get(userId) || 0; }
    _userQueued(userId) { return this.queue.filter((j) => j.userId === userId).length; }

    stats() {
        return {
            active: this.active,
            queued: this.queue.length,
            maxConcurrent: this.cfg.maxConcurrent,
            perUserConcurrent: this.cfg.perUserConcurrent,
            activeByUser: Object.fromEntries(this.activeByUser),
            completed: this.completed,
            rejected: this.rejected,
            timedOut: this.timedOut,
        };
    }

    /**
     * Run fn({ signal, userId }) under the caps. Excess jobs wait FIFO;
     * a job whose user is at their per-user cap is skipped (not blocking
     * other users) until a slot for them frees.
     * Rejects with code QUEUE_FULL / USER_QUEUE_FULL / QUEUE_TIMEOUT /
     * DOWNLOAD_TIMEOUT. NOTE: on DOWNLOAD_TIMEOUT the caller is released
     * but the slot stays occupied until fn actually settles, so a hung
     * yt-dlp cannot be stacked over by new downloads.
     */
    run(userId, fn, opts = {}) {
        const uid = String(userId || "unknown");
        const timeoutMs = opts.timeoutMs ?? this.cfg.timeoutMs;
        const queueTimeoutMs = opts.queueTimeoutMs ?? this.cfg.queueTimeoutMs;
        return new Promise((resolve, reject) => {
            const job = { userId: uid, fn, timeoutMs, resolve, reject, queueTimer: null };
            const canRunNow =
                this.active < this.cfg.maxConcurrent &&
                this._userActive(uid) < this.cfg.perUserConcurrent &&
                !this.queue.some((j) => this._userActive(j.userId) < this.cfg.perUserConcurrent);
            if (canRunNow) return this._start(job);
            if (this._userQueued(uid) >= this.cfg.maxPerUserQueue) {
                this.rejected++;
                return reject(makeError("USER_QUEUE_FULL",
                    "too many downloads already waiting for this user"));
            }
            if (this.queue.length >= this.cfg.maxQueue) {
                this.rejected++;
                return reject(makeError("QUEUE_FULL", "download queue is full, try again shortly"));
            }
            if (queueTimeoutMs > 0) {
                job.queueTimer = setTimeout(() => {
                    const i = this.queue.indexOf(job);
                    if (i !== -1) this.queue.splice(i, 1);
                    this.rejected++;
                    reject(makeError("QUEUE_TIMEOUT", "download waited too long in queue"));
                }, queueTimeoutMs);
            }
            this.queue.push(job);
        });
    }

    _start(job) {
        if (job.queueTimer) clearTimeout(job.queueTimer);
        this.active++;
        this.activeByUser.set(job.userId, this._userActive(job.userId) + 1);
        const ctrl = new AbortController();
        // The real work. Its settlement — not the timeout race — frees
        // the slot, so a hung yt-dlp cannot be stacked over.
        const real = Promise.resolve().then(
            () => job.fn({ signal: ctrl.signal, userId: job.userId }));
        let timer = null;
        const timeout = new Promise((_, reject) => {
            if (!(job.timeoutMs > 0)) return; // 0 = no timeout
            timer = setTimeout(() => {
                ctrl.abort();
                this.timedOut++;
                reject(makeError("DOWNLOAD_TIMEOUT",
                    `download timed out after ${job.timeoutMs}ms`));
            }, job.timeoutMs);
        });
        Promise.race([real, timeout]).then(job.resolve, job.reject)
            .finally(() => { if (timer) clearTimeout(timer); });
        real.then(() => this._release(job), () => this._release(job));
    }

    _release(job) {
        this.active--;
        const n = this._userActive(job.userId) - 1;
        if (n <= 0) this.activeByUser.delete(job.userId);
        else this.activeByUser.set(job.userId, n);
        this.completed++;
        this._pump();
    }

    _pump() {
        while (this.active < this.cfg.maxConcurrent) {
            const i = this.queue.findIndex(
                (j) => this._userActive(j.userId) < this.cfg.perUserConcurrent);
            if (i === -1) return;
            const [job] = this.queue.splice(i, 1);
            this._start(job);
        }
    }
}

// Shared singleton for the bot process + convenience wrapper.
const limiter = new DownloadLimiter();
function runDownload(userId, fn, opts) { return limiter.run(userId, fn, opts); }

/** Friendly English line for the limiter's own rejection codes. */
function friendlyMessage(err) {
    switch (err && err.code) {
        case "QUEUE_FULL":
        case "USER_QUEUE_FULL":
            return "⏳ Too many downloads running, try again in a bit.";
        case "QUEUE_TIMEOUT":
        case "DOWNLOAD_TIMEOUT":
            return "❌ The download took too long — try again in a bit.";
        case "TOO_BIG":
            return "❌ This video is bigger than 16MB, I cannot send it on WhatsApp.";
        case "URL_NOT_ALLOWED":
            return "❌ This link is not supported — send an Instagram, Facebook, YouTube, TikTok or X link.";
        default:
            return null; // caller keeps its existing error handling
    }
}

module.exports = {
    MAX_BYTES,
    DEFAULTS,
    ALLOWED_HOSTS,
    ADULT_HOSTS,
    checkUrl,
    isAllowedUrl,
    assertAllowedUrl,
    checkSize,
    assertSize,
    enforceFileSize,
    assertContentLength,
    withTimeout,
    DownloadLimiter,
    limiter,
    runDownload,
    friendlyMessage,
};
