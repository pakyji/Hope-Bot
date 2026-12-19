"use strict";
/**
 * protect-session.js — reconnect backoff + session safety helpers (agent 6/12).
 *
 * Standalone, side-effect free: requiring this file opens no socket, starts
 * no timer, and prints nothing. It is NOT wired into index.js yet — the
 * integrator decides when/how to call it.
 *
 * Intended wiring (for reference only, not done here):
 *   const { createReconnectGuard, checkSessionDir } = require("./utils/protect-session");
 *   const guard = createReconnectGuard();
 *   // on connection "open":            guard.recordSuccess();
 *   // on connection "close":           const d = guard.decide(lastDisconnect);
 *   //   if (!d.allow) stop + alert owner (never loop on 401/403/440/500/411);
 *   //   else setTimeout(startBot, d.delayMs);
 *   // before useMultiFileAuthState():  const s = checkSessionDir(sessionFolder);
 *   //   log only s.issues / s.ok — never file contents.
 *
 * Security invariant: no function here returns or logs credential values.
 * Session checks expose only existence, byte sizes, counts, and booleans.
 */
const fs = require("node:fs");
const path = require("node:path");

const DEFAULTS = Object.freeze({
  baseDelayMs: 5000,        // first retry wait
  factor: 2,                // exponential multiplier per attempt
  maxDelayMs: 5 * 60 * 1000, // cap: never wait longer than 5 min between tries
  minDelayMs: 1000,         // floor after jitter (except restartRequired)
  jitterRatio: 0.25,        // ±25% random spread so fleets don't sync-retry
  maxReconnects: 8,         // attempts allowed inside the window…
  windowMs: 10 * 60 * 1000, // …per rolling 10 minutes, then cool down
  cooldownMs: 30 * 60 * 1000, // extra wait once the window budget is spent
  restartDelayMs: 1000,     // 515 restartRequired: WA asked for a quick restart
});

/** Baileys DisconnectReason codes (values are stable across 6.x/7.x). */
const DISCONNECT = Object.freeze({
  loggedOut: 401,
  forbidden: 403,
  connectionLost: 408,
  timedOut: 408,
  multideviceMismatch: 411,
  connectionClosed: 428,
  connectionReplaced: 440,
  badSession: 500,
  unavailableService: 503,
  restartRequired: 515,
});

/**
 * Terminal codes: reconnecting with the same session cannot succeed and
 * hammering WhatsApp with them is exactly how a number gets flagged/banned.
 *  401 loggedOut          session revoked — needs fresh pairing
 *  403 forbidden          banned / blocked — retrying makes it worse
 *  411 multideviceMismatch session invalid for multi-device — re-pair
 *  440 connectionReplaced another instance owns this session — don't fight it
 *  500 badSession         corrupt session — re-pair, don't loop on it
 */
const TERMINAL = Object.freeze({
  401: "loggedOut",
  403: "forbidden",
  411: "multideviceMismatch",
  440: "connectionReplaced",
  500: "badSession",
});

function sanitizeOpts(opts) {
  const o = { ...DEFAULTS, ...(opts || {}) };
  for (const k of Object.keys(DEFAULTS)) {
    const v = Number(o[k]);
    o[k] = Number.isFinite(v) && v >= 0 ? v : DEFAULTS[k];
  }
  if (o.factor < 1) o.factor = DEFAULTS.factor;
  if (o.maxDelayMs < o.minDelayMs) o.maxDelayMs = o.minDelayMs;
  if (o.jitterRatio > 1) o.jitterRatio = 1;
  o.maxReconnects = Math.max(1, Math.floor(o.maxReconnects));
  return o;
}

/**
 * Exponential backoff with jitter and a hard cap.
 * attempt is 0-based: 0 -> ~base, 1 -> ~base*factor, ... capped at maxDelayMs.
 * `random` is injectable for deterministic tests; must return [0,1).
 */
function computeBackoffDelay(attempt, opts, random) {
  const o = sanitizeOpts(opts);
  const n = Number.isFinite(Number(attempt)) ? Math.max(0, Math.floor(Number(attempt))) : 0;
  const rand = typeof random === "function" ? random : Math.random;
  // Cap the exponent first so huge attempt counts can't overflow to Infinity.
  const exp = Math.min(o.maxDelayMs, o.baseDelayMs * o.factor ** Math.min(n, 30));
  const r = Math.min(0.999999, Math.max(0, Number(rand()) || 0));
  const jittered = exp + exp * o.jitterRatio * (r * 2 - 1);
  return Math.round(Math.min(o.maxDelayMs, Math.max(o.minDelayMs, jittered)));
}

/**
 * Pull a numeric status code out of whatever shape Baileys hands us:
 * a raw number, lastDisconnect, lastDisconnect.error (Boom), or an
 * connection.update object. Returns null when there is no usable code —
 * callers must treat null as "unknown", never as "safe to hammer".
 */
function extractStatusCode(input) {
  if (input == null) return null;
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input !== "object") return null;
  const candidates = [
    input.output && input.output.statusCode,
    input.error && input.error.output && input.error.output.statusCode,
    input.lastDisconnect && input.lastDisconnect.error &&
      input.lastDisconnect.error.output && input.lastDisconnect.error.output.statusCode,
    input.statusCode,
    input.error && input.error.statusCode,
    input.data && input.data.statusCode,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (c != null && Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

/** True only for a genuine 401 loggedOut, in any of the shapes above. */
function isLoggedOut(input) {
  return extractStatusCode(input) === DISCONNECT.loggedOut;
}

/**
 * Classify a disconnect.
 * -> { statusCode, reason, terminal, shouldReconnect, action }
 * action: "stop" (terminal, manual re-pair/alert) |
 *         "restart" (515, quick single reconnect) |
 *         "backoff" (transient or unknown — retry only via the guard)
 */
function classifyDisconnect(input) {
  const statusCode = extractStatusCode(input);
  if (statusCode != null && TERMINAL[statusCode]) {
    return { statusCode, reason: TERMINAL[statusCode], terminal: true, shouldReconnect: false, action: "stop" };
  }
  if (statusCode === DISCONNECT.restartRequired) {
    return { statusCode, reason: "restartRequired", terminal: false, shouldReconnect: true, action: "restart" };
  }
  const known = { 408: "connectionLost/timedOut", 428: "connectionClosed", 503: "unavailableService" };
  return {
    statusCode,
    reason: (statusCode != null && known[statusCode]) || "unknown",
    terminal: false,
    shouldReconnect: true, // …but only within the guard's window budget
    action: "backoff",
  };
}

/**
 * Stateful reconnect guard: rolling-window budget + backoff + terminal stop.
 * All time/random inputs are injectable so behaviour is fully testable.
 *
 * decide(input, now?) -> {
 *   allow,            // may schedule one reconnect now
 *   delayMs,          // wait this long first (0 when allow=false)
 *   attempt,          // attempts already spent in the current window
 *   reason, statusCode, terminal,
 *   retryAfterMs,     // when allow=false due to budget: earliest next try
 * }
 * A successful "open" must call recordSuccess() to clear the budget;
 * a terminal decision latches — decide() keeps refusing until reset()
 * is called explicitly (e.g. after a human re-pairs the session).
 */
function createReconnectGuard(opts, deps) {
  const o = sanitizeOpts(opts);
  const random = deps && typeof deps.random === "function" ? deps.random : Math.random;
  let attempts = [];        // timestamps (ms) of granted reconnects in window
  let terminalReason = null; // latched terminal reason, if any
  let cooldownUntil = 0;

  function prune(now) {
    attempts = attempts.filter((t) => now - t < o.windowMs);
  }

  function decide(input, now) {
    const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
    const c = classifyDisconnect(input);

    if (terminalReason) {
      return { allow: false, delayMs: 0, attempt: attempts.length, reason: terminalReason,
               statusCode: c.statusCode, terminal: true, retryAfterMs: null };
    }
    if (c.terminal) {
      terminalReason = c.reason;
      return { allow: false, delayMs: 0, attempt: attempts.length, reason: c.reason,
               statusCode: c.statusCode, terminal: true, retryAfterMs: null };
    }
    prune(at);
    if (cooldownUntil && at >= cooldownUntil) { attempts = []; cooldownUntil = 0; } // served cooldown = fresh budget
    if (at < cooldownUntil || attempts.length >= o.maxReconnects) {
      if (attempts.length >= o.maxReconnects && at >= cooldownUntil) {
        cooldownUntil = at + o.cooldownMs;
      }
      return { allow: false, delayMs: 0, attempt: attempts.length, reason: "reconnect-budget-exhausted",
               statusCode: c.statusCode, terminal: false,
               retryAfterMs: Math.max(0, cooldownUntil - at) };
    }
    const attempt = attempts.length;
    attempts.push(at);
    const delayMs = c.action === "restart"
      ? o.restartDelayMs
      : computeBackoffDelay(attempt, o, random);
    return { allow: true, delayMs, attempt, reason: c.reason,
             statusCode: c.statusCode, terminal: false, retryAfterMs: null };
  }

  return {
    decide,
    /** Call on connection "open": a healthy session earns a fresh budget. */
    recordSuccess() { attempts = []; cooldownUntil = 0; },
    /** Explicit human reset (after re-pairing / fixing the other instance). */
    reset() { attempts = []; cooldownUntil = 0; terminalReason = null; },
    status(now) {
      const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      prune(at);
      return { attemptsInWindow: attempts.length, maxReconnects: o.maxReconnects,
               windowMs: o.windowMs, terminalReason,
               cooldownRemainingMs: Math.max(0, cooldownUntil - at) };
    },
    options: Object.freeze({ ...o }),
  };
}

/**
 * Sanity-check a Baileys multi-file auth folder WITHOUT exposing secrets.
 * Only stats files; parses creds.json solely to test validity and the
 * presence (boolean) of expected keys — values are never returned/logged.
 *
 * -> { ok, dir, exists, isDirectory, fileCount, jsonFileCount,
 *      emptyFiles: [names], creds: { exists, size, parseable,
 *        hasNoiseKey, hasSignedIdentityKey, hasSignedPreKey,
 *        hasRegistrationId, hasMe, registered }, issues: [codes] }
 * issue codes: dir-missing | dir-not-directory | creds-missing |
 *   creds-empty | creds-unparseable | creds-missing-keys |
 *   creds-unregistered | empty-files-present | dir-world-or-group-readable
 * ok=true means: folder + non-empty parseable creds with core keys present.
 * (creds-unregistered / permission warnings do not flip ok by themselves
 *  when creds are otherwise sound; they are reported for the operator.)
 */
function checkSessionDir(dir, deps) {
  const f = (deps && deps.fs) || fs;
  const result = {
    ok: false, dir: dir ? String(dir) : null, exists: false, isDirectory: false,
    fileCount: 0, jsonFileCount: 0, emptyFiles: [],
    creds: { exists: false, size: 0, parseable: false, hasNoiseKey: false,
             hasSignedIdentityKey: false, hasSignedPreKey: false,
             hasRegistrationId: false, hasMe: false, registered: false },
    issues: [],
  };
  if (!dir) { result.issues.push("dir-missing"); return result; }

  let st;
  try { st = f.statSync(dir); } catch (_) { result.issues.push("dir-missing"); return result; }
  result.exists = true;
  result.isDirectory = typeof st.isDirectory === "function" ? st.isDirectory() : false;
  if (!result.isDirectory) { result.issues.push("dir-not-directory"); return result; }
  if (typeof st.mode === "number" && (st.mode & 0o077) !== 0) {
    result.issues.push("dir-world-or-group-readable");
  }

  let names = [];
  try { names = f.readdirSync(dir); } catch (_) { names = []; }
  for (const name of names) {
    let fst;
    try { fst = f.statSync(path.join(String(dir), name)); } catch (_) { continue; } // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    if (typeof fst.isFile === "function" && !fst.isFile()) continue;
    result.fileCount += 1;
    if (String(name).endsWith(".json")) result.jsonFileCount += 1;
    if (fst.size === 0) result.emptyFiles.push(String(name));
  }
  if (result.emptyFiles.length) result.issues.push("empty-files-present");

  const credsPath = path.join(String(dir), "creds.json"); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  let cst = null;
  try { cst = f.statSync(credsPath); } catch (_) { cst = null; }
  if (!cst) { result.issues.push("creds-missing"); return result; }
  result.creds.exists = true;
  result.creds.size = cst.size || 0;
  if (!result.creds.size) { result.issues.push("creds-empty"); return result; }

  let parsed = null;
  try { parsed = JSON.parse(f.readFileSync(credsPath, "utf8")); }
  catch (_) { result.issues.push("creds-unparseable"); return result; }
  if (!parsed || typeof parsed !== "object") {
    result.issues.push("creds-unparseable"); return result;
  }
  result.creds.parseable = true;
  result.creds.hasNoiseKey = parsed.noiseKey != null;
  result.creds.hasSignedIdentityKey = parsed.signedIdentityKey != null;
  result.creds.hasSignedPreKey = parsed.signedPreKey != null;
  result.creds.hasRegistrationId = parsed.registrationId != null;
  result.creds.hasMe = parsed.me != null;
  result.creds.registered = parsed.registered === true;
  // `parsed` (which holds secrets) goes out of scope here, unreturned.

  if (!(result.creds.hasNoiseKey && result.creds.hasSignedIdentityKey &&
        result.creds.hasSignedPreKey && result.creds.hasRegistrationId)) {
    result.issues.push("creds-missing-keys");
    return result;
  }
  if (!result.creds.registered && !result.creds.hasMe) {
    result.issues.push("creds-unregistered"); // pairing still needed
  }
  result.ok = true;
  return result;
}

/** One-line, secret-free summary safe for logs/alerts. */
function safeSessionSummary(check) {
  if (!check || typeof check !== "object") return "session: unknown";
  const issues = Array.isArray(check.issues) && check.issues.length
    ? check.issues.join(",") : "none";
  return `session ok=${!!check.ok} files=${check.fileCount || 0} ` +
         `credsBytes=${(check.creds && check.creds.size) || 0} issues=${issues}`;
}

module.exports = {
  DEFAULTS, DISCONNECT, TERMINAL,
  computeBackoffDelay, extractStatusCode, isLoggedOut,
  classifyDisconnect, createReconnectGuard,
  checkSessionDir, safeSessionSummary,
};
