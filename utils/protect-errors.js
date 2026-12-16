"use strict";
/**
 * protect-errors.js — ban-protection agent 7/12: error handling.
 *
 * Standalone, side-effect free: requiring this file opens no socket,
 * starts no timer, and prints nothing. It is NOT wired into index.js
 * yet — the integrator decides when/how to call it. No deploy here.
 *
 * Why: index.js currently answers EVERY command failure with an error
 * message (dispatch catch), unthrottled. A failing command spammed in
 * a group = a burst of identical bot messages, and replying to a
 * rate-overlimit (429) / closed-socket error with yet another send
 * makes the underlying problem worse. This module fixes that layer:
 *
 *   1. classifyError(err)      Baileys/Boom errors -> kind + advice.
 *   2. safeExecute(fn, ctx)    async wrapper that NEVER throws, logs
 *                              once (sanitised), and sends at most a
 *                              rate-limited generic error reply.
 *   3. wrapCommand(cmd)        same, shaped like commands/*.js
 *                              ({ name, execute(sock,msg,sender,args) }).
 *   4. createErrorReplyLimiter one error reply per chat per cooldown,
 *                              plus a global cap across all chats.
 *   5. backoffAdvice(...)      how long to wait before any retry,
 *                              honouring retry-after when present.
 *   6. createFailureTracker    consecutive-failure counts so repeated
 *                              429s escalate the pause instead of
 *                              resetting it every time.
 *
 * Hard rules baked in:
 *   - NEVER send an error reply for rate-overlimit, not-authorized,
 *     forbidden, connection-closed/replaced or restart-required:
 *     the send either cannot land or deepens the rate limit.
 *   - NEVER put err.message / stack in a user-facing reply (paths,
 *     URLs and keys leak that way). Replies are fixed generic text.
 *   - NEVER retry the error reply itself if that send fails.
 *   - Retry advice is for idempotent operations only; a failed send
 *     may already have landed, so blind resend = duplicates.
 *   - Reconnect timing itself belongs to protect-session.js; the
 *     backoff here is for retrying/pausing the failed operation.
 *
 * Intended wiring (for reference only, not done here):
 *   const { wrapCommand } = require("./utils/protect-errors");
 *   // at load time: commands.set(name, wrapCommand(command));
 *   // then the dispatch catch in index.js must become log-only,
 *   // otherwise the user gets two error replies per failure.
 *   // index.js already installs unhandledRejection handlers, so do
 *   // NOT also call installGlobalErrorGuards() there (double logs).
 */

const DEFAULTS = Object.freeze({
    errorReplyCooldownMs: 60 * 1000, // max 1 error reply per chat / min
    globalErrorRepliesPerWindow: 5,  // …and max 5 across all chats…
    globalWindowMs: 60 * 1000,       // …per rolling minute
    maxTrackedChats: 500,            // limiter memory bound
    jitterRatio: 0.25,               // ±25% spread on backoff delays
    maxBackoffMs: 5 * 60 * 1000,     // default backoff ceiling
    rateLimitMaxBackoffMs: 15 * 60 * 1000, // 429s earn a longer ceiling
    failureQuietMs: 10 * 60 * 1000,  // tracker counts decay after quiet
    globalLogThrottleMs: 10 * 1000,  // same-kind global logs at most /10s
});

const GENERIC_REPLY = "❌ An error occurred while executing this command.";
const TIMEOUT_REPLY = "❌ This command did not finish in time, try again in a bit.";

/**
 * Per-kind policy. baseBackoffMs is the first retry wait (doubled per
 * attempt); 0 / retryable:false means "do not retry this operation".
 * shouldReply=false kinds are log-only, for the reasons in the header.
 */
const KIND_POLICY = Object.freeze({
    rate_overlimit:     { retryable: true,  fatal: false, shouldReply: false, pauseSends: true,  baseBackoffMs: 30000, action: "backoff-and-retry-if-idempotent", advice: "WhatsApp rate limit hit (429). Stop sending, wait out the backoff, then resume slowly — sending error replies now deepens the limit." },
    not_authorized:     { retryable: false, fatal: true,  shouldReply: false, pauseSends: true,  baseBackoffMs: 0,     action: "stop-and-repair",                 advice: "Session not authorized / logged out (401). Do not retry or reconnect-loop; the number needs fresh pairing." },
    forbidden:          { retryable: false, fatal: true,  shouldReply: false, pauseSends: true,  baseBackoffMs: 0,     action: "stop-do-not-retry",               advice: "Forbidden (403) — possibly restricted/banned. Retrying makes it worse; stop and check the number manually." },
    connection_replaced:{ retryable: false, fatal: true,  shouldReply: false, pauseSends: true,  baseBackoffMs: 0,     action: "stop-do-not-retry",               advice: "Another instance owns this session (440). Do not fight it — exactly one instance may run (never start the stopped backup on the same session)." },
    bad_session:        { retryable: false, fatal: true,  shouldReply: false, pauseSends: true,  baseBackoffMs: 0,     action: "stop-and-repair",                 advice: "Bad/corrupt session. Re-pair instead of looping on it." },
    connection_closed:  { retryable: true,  fatal: false, shouldReply: false, pauseSends: true,  baseBackoffMs: 5000,  action: "wait-for-reconnect",              advice: "Connection closed (428). Queue nothing, send nothing; wait for the reconnect path (protect-session) before retrying idempotent work." },
    restart_required:   { retryable: true,  fatal: false, shouldReply: false, pauseSends: true,  baseBackoffMs: 1000,  action: "restart-socket",                  advice: "WhatsApp asked for a restart (515). Restart the socket promptly, then resume." },
    unavailable:        { retryable: true,  fatal: false, shouldReply: false, pauseSends: true,  baseBackoffMs: 15000, action: "backoff-and-retry-if-idempotent", advice: "Service unavailable (503). Back off before retrying; do not hammer." },
    timeout:            { retryable: true,  fatal: false, shouldReply: true,  pauseSends: false, baseBackoffMs: 2000,  action: "backoff-and-retry-if-idempotent", advice: "Timed out (408). The operation may still have landed — retry only if idempotent." },
    network:            { retryable: true,  fatal: false, shouldReply: false, pauseSends: false, baseBackoffMs: 5000,  action: "backoff-and-retry-if-idempotent", advice: "Network failure. Back off; retry only idempotent work (a send may already have landed)." },
    server_error:       { retryable: true,  fatal: false, shouldReply: true,  pauseSends: false, baseBackoffMs: 5000,  action: "backoff-and-retry-if-idempotent", advice: "Upstream/server 5xx. Back off before retrying." },
    bad_request:        { retryable: false, fatal: false, shouldReply: true,  pauseSends: false, baseBackoffMs: 0,     action: "fix-request",                     advice: "Bad request (400). Retrying unchanged will fail the same way; fix the input." },
    not_found:          { retryable: false, fatal: false, shouldReply: true,  pauseSends: false, baseBackoffMs: 0,     action: "fix-request",                     advice: "Not found (404) — chat/group/resource may not exist or bot is not a member. Do not retry-loop." },
    unknown:            { retryable: false, fatal: false, shouldReply: true,  pauseSends: false, baseBackoffMs: 0,     action: "log-only",                        advice: "Unclassified error. Log it; do not blind-retry a possibly half-done operation." },
});

function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function clampAttempt(attempt) {
    const n = Math.floor(Number(attempt));
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(n, 10);
}

/** Boom (Baileys) puts the code at err.output.statusCode; other libs vary. */
function extractStatusCode(err, depth) {
    if (!err || typeof err !== "object" || (depth || 0) > 3) return null;
    const candidates = [
        err.output && err.output.statusCode,
        err.statusCode,
        err.status,
        err.response && err.response.status,
        err.data && err.data.statusCode,
        typeof err.code === "number" || /^\d{3}$/.test(String(err.code || "")) ? err.code : null,
    ];
    for (const c of candidates) {
        const n = num(c);
        if (n !== null && n >= 100 && n <= 599) return Math.round(n);
    }
    return extractStatusCode(err.cause, (depth || 0) + 1);
}

/** retry-after in ms from the shapes Baileys/HTTP clients actually use. */
function extractRetryAfterMs(err) {
    if (!err || typeof err !== "object") return null;
    const direct = num(err.retryAfterMs) ?? num(err.retry_after_ms);
    if (direct !== null && direct > 0) return Math.round(direct);
    const secs = num(err.retryAfter) ?? num(err.retry_after) ??
        num(err.headers && (err.headers["retry-after"] || err.headers["Retry-After"])) ??
        num(err.response && err.response.headers &&
            (err.response.headers["retry-after"] || err.response.headers["Retry-After"]));
    if (secs !== null && secs > 0) return Math.round(secs * 1000);
    return null;
}

function errorText(err) {
    if (err == null) return "";
    if (typeof err === "string") return err;
    const parts = [
        err.message, err.name, typeof err.code === "string" ? err.code : "",
        err.output && err.output.payload && err.output.payload.error,
        err.output && err.output.payload && err.output.payload.message,
    ];
    return parts.filter(Boolean).join(" ");
}

/**
 * Classify any thrown value. Specific Baileys strings win over bare
 * status codes (a generic HTTP 500 from some API is NOT a bad session;
 * only an explicit bad-session message is).
 */
function classifyError(err) {
    const statusCode = extractStatusCode(err);
    const text = errorText(err).toLowerCase();
    let kind = "unknown";

    if (statusCode === 429 || /rate[-_ ]?overlimit|too many requests|rate[-_ ]?limit/.test(text)) kind = "rate_overlimit";
    else if (/not[-_ ]?authorized|unauthorized|logged ?out/.test(text) || statusCode === 401) kind = "not_authorized";
    else if (statusCode === 440 || /connection replaced|replaced by another/.test(text)) kind = "connection_replaced";
    else if (/bad session|session.*(corrupt|invalid)/.test(text)) kind = "bad_session";
    else if (statusCode === 403 || /\bforbidden\b/.test(text)) kind = "forbidden";
    else if (statusCode === 515 || /restart required/.test(text)) kind = "restart_required";
    else if (statusCode === 428 || /connection closed|socket closed|websocket.*closed|connection terminated/.test(text)) kind = "connection_closed";
    else if (statusCode === 503 || /service unavailable|unavailable service/.test(text)) kind = "unavailable";
    else if (statusCode === 408 || /etimedout|timed ?out|timeout/.test(text)) kind = "timeout";
    else if (/econnreset|econnrefused|enotfound|eai_again|socket hang ?up|fetch failed|network/.test(text)) kind = "network";
    else if (statusCode === 400) kind = "bad_request";
    else if (statusCode === 404) kind = "not_found";
    else if (statusCode !== null && statusCode >= 500) kind = "server_error";

    const p = KIND_POLICY[kind];
    return {
        kind,
        statusCode,
        retryable: p.retryable,
        fatal: p.fatal,
        shouldReply: p.shouldReply,
        pauseSends: p.pauseSends,
        action: p.action,
        advice: p.advice,
        retryAfterMs: extractRetryAfterMs(err),
        // Fixed text only — never derived from err.message.
        userMessage: kind === "timeout" ? TIMEOUT_REPLY : GENERIC_REPLY,
    };
}

/**
 * Backoff advice for retrying the failed operation (not reconnecting —
 * that is protect-session's job). Accepts an error, a classification,
 * or a kind string. attempt is 0-based (0 = first failure).
 * delayMs is null when retrying is not advised at all, so a caller
 * cannot mistake "no retry" for "retry immediately".
 */
function backoffAdvice(errOrKind, attempt, opts) {
    const o = opts || {};
    const c = typeof errOrKind === "string"
        ? { kind: KIND_POLICY[errOrKind] ? errOrKind : "unknown", retryAfterMs: null }
        : (errOrKind && KIND_POLICY[errOrKind.kind] ? errOrKind : classifyError(errOrKind));
    const policy = KIND_POLICY[c.kind] || KIND_POLICY.unknown;
    const att = clampAttempt(attempt);

    if (!policy.retryable) {
        return {
            kind: c.kind, attempt: att, retry: false, delayMs: null,
            pauseSends: policy.pauseSends, action: policy.action, advice: policy.advice,
        };
    }
    const cap = num(o.maxBackoffMs) ??
        (c.kind === "rate_overlimit" ? DEFAULTS.rateLimitMaxBackoffMs : DEFAULTS.maxBackoffMs);
    const jitterRatio = Math.min(Math.max(num(o.jitterRatio) ?? DEFAULTS.jitterRatio, 0), 0.9);
    const random = typeof o.random === "function" ? o.random : Math.random;

    let delay = policy.baseBackoffMs * Math.pow(2, att);
    delay = delay * (1 + (random() * 2 - 1) * jitterRatio);
    // A server-provided retry-after is a floor, never shortened by jitter.
    if (c.retryAfterMs) delay = Math.max(delay, c.retryAfterMs);
    delay = Math.round(Math.min(Math.max(delay, policy.baseBackoffMs), Math.max(cap, policy.baseBackoffMs)));

    return {
        kind: c.kind, attempt: att, retry: true, delayMs: delay,
        pauseSends: policy.pauseSends, action: policy.action, advice: policy.advice,
    };
}

/**
 * Error-reply limiter: at most one error reply per chat per cooldown
 * (any kind — a chat does not need a tour of failure modes), plus a
 * global rolling cap so a bot-wide outage cannot fan out into an
 * error message in every group at once. Denied attempts record
 * nothing, so they never extend the cooldown. No timers; pruning is
 * lazy and the map is size-bounded.
 */
function createErrorReplyLimiter(opts) {
    const o = opts || {};
    const cooldownMs = Math.max(0, num(o.cooldownMs) ?? num(o.errorReplyCooldownMs) ?? DEFAULTS.errorReplyCooldownMs);
    const globalMax = Math.max(0, Math.floor(num(o.globalMaxPerWindow) ?? num(o.globalErrorRepliesPerWindow) ?? DEFAULTS.globalErrorRepliesPerWindow));
    const windowMs = Math.max(1, num(o.windowMs) ?? num(o.globalWindowMs) ?? DEFAULTS.globalWindowMs);
    const maxTracked = Math.max(1, Math.floor(num(o.maxTrackedChats) ?? DEFAULTS.maxTrackedChats));
    const now = typeof o.now === "function" ? o.now : Date.now;

    const lastByChat = new Map(); // jid -> { at, kind }
    let globalHits = [];          // timestamps inside the window
    let allowed = 0, denied = 0;

    function prune(t) {
        globalHits = globalHits.filter((x) => t - x < windowMs);
        if (lastByChat.size > maxTracked) {
            for (const [k, v] of lastByChat) {
                if (t - v.at >= cooldownMs) lastByChat.delete(k);
            }
            while (lastByChat.size > maxTracked) {
                lastByChat.delete(lastByChat.keys().next().value); // oldest first
            }
        }
    }

    function tryAcquire(jid, kind) {
        const t = now();
        prune(t);
        const key = String(jid || "unknown");
        const last = lastByChat.get(key);
        if (last && t - last.at < cooldownMs) {
            denied++;
            return { allowed: false, reason: "chat-cooldown", retryAfterMs: cooldownMs - (t - last.at) };
        }
        if (globalHits.length >= globalMax) {
            denied++;
            const retryAfterMs = globalHits.length ? windowMs - (t - globalHits[0]) : windowMs;
            return { allowed: false, reason: "global-limit", retryAfterMs: Math.max(0, retryAfterMs) };
        }
        lastByChat.set(key, { at: t, kind: kind || "unknown" });
        globalHits.push(t);
        allowed++;
        return { allowed: true, reason: "ok", retryAfterMs: 0 };
    }

    return {
        tryAcquire,
        /** Would a reply to this chat be allowed right now? (no recording) */
        peek(jid) {
            const t = now();
            prune(t);
            const last = lastByChat.get(String(jid || "unknown"));
            if (last && t - last.at < cooldownMs) return { allowed: false, reason: "chat-cooldown", retryAfterMs: cooldownMs - (t - last.at) };
            if (globalHits.length >= globalMax) return { allowed: false, reason: "global-limit", retryAfterMs: windowMs };
            return { allowed: true, reason: "ok", retryAfterMs: 0 };
        },
        reset(jid) {
            if (jid === undefined) { lastByChat.clear(); globalHits = []; allowed = 0; denied = 0; }
            else lastByChat.delete(String(jid));
        },
        stats() {
            prune(now());
            return { allowed, denied, trackedChats: lastByChat.size, globalHitsInWindow: globalHits.length };
        },
    };
}

/** Shared limiter so the default wiring is protected without setup. */
const defaultErrorReplyLimiter = createErrorReplyLimiter();

/** One-line, secret-scrubbed error text for logs. Never a stack. */
function sanitizeForLog(err) {
    let s = errorText(err) || String(err == null ? "unknown error" : err);
    s = s.replace(/\s+/g, " ")
        .replace(/(token|api[-_ ]?key|password|secret|authorization|cookie)\s*[:=]\s*\S+/gi, "$1=[redacted]")
        .replace(/bearer\s+\S+/gi, "bearer [redacted]")
        .replace(/([?&](?:key|token|auth|sig|signature)=)[^&\s]+/gi, "$1[redacted]");
    return s.length > 300 ? s.slice(0, 297) + "..." : s;
}

function safeLog(logger, line) {
    try {
        if (logger === false) return;
        if (typeof logger === "function") logger(line);
        else console.error(line);
    } catch (e) { /* a broken logger must never break error handling */ }
}

/**
 * Run fn(); NEVER throw. On failure: classify, log one sanitised line,
 * and — only when the kind allows it and the limiter permits — send
 * one generic error reply. The reply send itself is guarded and never
 * retried. Returns { ok:true, value } or
 * { ok:false, error, classification, backoff, replied,
 *   replySuppressedReason, sendErrorClassification? }.
 *
 * ctx: { sock, msg, sender|jid, label|commandName, attempt, limiter,
 *        logger (fn|false), reply (false disables), replyText
 *        (string | fn(classification)->string), onError(err, result) }
 */
async function safeExecute(fn, ctx) {
    const c = ctx || {};
    const label = String(c.label || c.commandName || "operation").slice(0, 60);
    try {
        if (typeof fn !== "function") throw new TypeError("safeExecute: fn is not a function");
        const value = await fn();
        return { ok: true, value };
    } catch (err) {
        const classification = classifyError(err);
        const backoff = backoffAdvice(classification, c.attempt, c.backoffOpts);
        safeLog(c.logger,
            `[protect-errors] ${label} failed kind=${classification.kind}` +
            (classification.statusCode ? ` status=${classification.statusCode}` : "") +
            ` action=${classification.action}: ${sanitizeForLog(err)}`);

        const result = {
            ok: false, error: err, classification, backoff,
            replied: false, replySuppressedReason: null,
        };

        const jid = c.sender || c.jid || c.chatJid;
        const sock = c.sock;
        if (c.reply === false) result.replySuppressedReason = "disabled";
        else if (!classification.shouldReply) result.replySuppressedReason = "kind-no-reply";
        else if (!sock || typeof sock.sendMessage !== "function" || !jid) result.replySuppressedReason = "no-sock-or-jid";
        else {
            const limiter = c.limiter || defaultErrorReplyLimiter;
            let gate;
            try { gate = limiter.tryAcquire(jid, classification.kind); }
            catch (e) { gate = { allowed: false, reason: "limiter-error" }; }
            if (!gate.allowed) {
                result.replySuppressedReason = gate.reason;
                result.replyRetryAfterMs = gate.retryAfterMs;
            } else {
                let text = classification.userMessage;
                try {
                    if (typeof c.replyText === "string" && c.replyText) text = c.replyText;
                    else if (typeof c.replyText === "function") text = String(c.replyText(classification) || text);
                } catch (e) { /* fall back to the generic text */ }
                try {
                    await sock.sendMessage(jid, { text }, c.msg ? { quoted: c.msg } : undefined);
                    result.replied = true;
                } catch (sendErr) {
                    // No retry, no second message: the limiter slot stays
                    // consumed on purpose so failures cannot loop.
                    result.replySuppressedReason = "reply-send-failed";
                    result.sendErrorClassification = classifyError(sendErr);
                    safeLog(c.logger,
                        `[protect-errors] ${label} error-reply send failed ` +
                        `kind=${result.sendErrorClassification.kind}: ${sanitizeForLog(sendErr)}`);
                }
            }
        }

        if (typeof c.onError === "function") {
            try { await c.onError(err, result); } catch (e) { /* hook must not throw through */ }
        }
        return result;
    }
}

/**
 * Wrap a commands/*.js module (or a bare execute fn) so its execute()
 * can never throw into the dispatcher and its failures get the
 * rate-limited generic reply instead of one message per failure.
 * Extra opts are merged into safeExecute's ctx per call.
 */
function wrapCommand(command, opts) {
    const o = opts || {};
    const isModule = command && typeof command === "object";
    const executeFn = isModule ? command.execute : command;
    const label = o.label || (isModule && command.name) || "command";

    async function execute(sock, msg, sender, args) {
        const self = this;
        return safeExecute(
            () => executeFn.call(self, sock, msg, sender, args),
            { ...o, sock, msg, sender, label });
    }
    if (isModule) return { ...command, execute };
    return execute;
}

/**
 * Consecutive-failure tracker: repeated failures of a kind escalate
 * the advised backoff (attempt = count-1) instead of each failure
 * looking like the first. Counts decay after a quiet period; a
 * success resets them. shouldPause tells the caller to stop outbound
 * work: immediately for fatal/rate-limit kinds, from the 3rd
 * consecutive failure otherwise. No timers, kinds are a fixed set.
 */
function createFailureTracker(opts) {
    const o = opts || {};
    const quietMs = Math.max(1, num(o.quietMs) ?? num(o.failureQuietMs) ?? DEFAULTS.failureQuietMs);
    const now = typeof o.now === "function" ? o.now : Date.now;
    const byKind = new Map(); // kind -> { count, lastAt }

    function recordFailure(err) {
        const classification = classifyError(err);
        const t = now();
        const prev = byKind.get(classification.kind);
        const count = prev && t - prev.lastAt < quietMs ? prev.count + 1 : 1;
        byKind.set(classification.kind, { count, lastAt: t });
        const backoff = backoffAdvice(classification, count - 1, o.backoffOpts);
        return {
            classification, count, backoff,
            shouldPause: classification.fatal || classification.kind === "rate_overlimit" || count >= 3,
        };
    }
    function recordSuccess(kind) {
        if (kind) byKind.delete(kind);
        else byKind.clear();
    }
    function snapshot() {
        const t = now();
        const out = {};
        for (const [kind, v] of byKind) {
            if (t - v.lastAt < quietMs) out[kind] = v.count;
        }
        return out;
    }
    return { recordFailure, recordSuccess, snapshot, reset: recordSuccess };
}

const guardedTargets = new WeakSet();
/**
 * Optional last-resort guards for fire-and-forget promises. Idempotent
 * per target; same-kind logs are throttled so a rejection storm cannot
 * flood the log. Returns an uninstall function. NOTE: index.js
 * already installs its own handlers — do not install both there.
 */
function installGlobalErrorGuards(opts) {
    const o = opts || {};
    const target = o.target || process;
    if (!target || typeof target.on !== "function") return () => {};
    if (guardedTargets.has(target)) return () => {};
    guardedTargets.add(target);

    const throttleMs = Math.max(0, num(o.logThrottleMs) ?? DEFAULTS.globalLogThrottleMs);
    const now = typeof o.now === "function" ? o.now : Date.now;
    const lastLogByKind = new Map();

    const handler = (err) => {
        try {
            const c = classifyError(err);
            const t = now();
            if (lastLogByKind.has(c.kind) && t - lastLogByKind.get(c.kind) < throttleMs) return;
            lastLogByKind.set(c.kind, t);
            safeLog(o.logger,
                `[protect-errors] unhandled kind=${c.kind}` +
                (c.statusCode ? ` status=${c.statusCode}` : "") +
                ` action=${c.action}: ${sanitizeForLog(err)}`);
        } catch (e) { /* guard must never throw */ }
    };
    target.on("unhandledRejection", handler);
    target.on("uncaughtException", handler);
    return function uninstall() {
        try {
            if (typeof target.removeListener === "function") {
                target.removeListener("unhandledRejection", handler);
                target.removeListener("uncaughtException", handler);
            }
        } catch (e) {}
        guardedTargets.delete(target);
    };
}

module.exports = {
    DEFAULTS,
    KIND_POLICY,
    GENERIC_REPLY,
    extractStatusCode,
    extractRetryAfterMs,
    classifyError,
    backoffAdvice,
    createErrorReplyLimiter,
    defaultErrorReplyLimiter,
    sanitizeForLog,
    safeExecute,
    wrapCommand,
    createFailureTracker,
    installGlobalErrorGuards,
};
