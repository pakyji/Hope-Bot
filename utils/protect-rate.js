"use strict";

/**
 * protect-rate.js — token-bucket rate limiter for ban protection.
 *
 * Purpose: pace the bot's outbound sends so a flood (one spammer, one
 * busy group, or many groups at once) cannot make the account send at
 * inhuman speed — a classic WhatsApp ban trigger.
 *
 * Three bucket scopes, checked together:
 *   user   — per triggering user   (default: burst 10, refill 20/min)
 *   chat   — per chat/group        (default: burst 20, refill 60/min)
 *   global — whole account, send pacing (default: burst 15, refill 60/min,
 *            i.e. ~1 send/sec sustained after the initial burst)
 *
 * Recommended wiring (before EVERY outbound send):
 *
 *   const rate = require("./utils/protect-rate");
 *   const gate = rate.tryAcquire({ user: senderJid, chat: chatJid });
 *   if (!gate.allowed) return; // drop silently, or wait gate.retryAfterMs
 *   await sock.sendMessage(chatJid, content);
 *
 * Object form hits user + chat + global (pass `global: false` to skip
 * pacing). String form hits exactly one bucket:
 *   check("global")  check("user:<jid>")  check("chat:<jid>")
 *   check("<jid>@g.us") -> chat,  check("<jid>@s.whatsapp.net") -> user
 *
 * check()  = peek only, consumes nothing.
 * record() = consume `cost` tokens (default 1) from every named bucket,
 *            atomically: if any bucket is short, NONE are consumed.
 * tryAcquire() = check + record in one synchronous step (preferred).
 *
 * No dependencies. CommonJS. Never throws on a denied request (returns
 * { allowed: false, ... }); throws TypeError only on programmer error
 * (bad key / bad cost / bad config).
 */

const MINUTE_MS = 60_000;

const DEFAULTS = Object.freeze({
  user: Object.freeze({ capacity: 10, refillPerMinute: 20 }),
  chat: Object.freeze({ capacity: 20, refillPerMinute: 60 }),
  global: Object.freeze({ capacity: 15, refillPerMinute: 60 }),
  // Memory hygiene: full buckets idle longer than this are pruned, and
  // each scope map is capped (oldest-idle evicted first).
  idlePruneMs: 10 * MINUTE_MS,
  maxBucketsPerScope: 10_000,
});

const SCOPES = ["user", "chat", "global"];

function isPosFinite(n) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function normalizeScopeConfig(scope, raw) {
  if (raw === null || raw === false) return null; // scope disabled
  const base = DEFAULTS[scope];
  const cfg = { ...base, ...(raw || {}) };
  // Convenience: { perMinute: 30 } sets refill; capacity defaults to it
  // only when capacity was not given explicitly.
  if (raw && raw.perMinute !== undefined) {
    cfg.refillPerMinute = raw.perMinute;
    if (raw.capacity === undefined) cfg.capacity = raw.perMinute;
  }
  if (!isPosFinite(cfg.capacity) || !isPosFinite(cfg.refillPerMinute)) {
    throw new TypeError(
      `protect-rate: ${scope} capacity/refillPerMinute must be positive numbers`
    );
  }
  return {
    capacity: cfg.capacity,
    refillPerMinute: cfg.refillPerMinute,
    refillPerMs: cfg.refillPerMinute / MINUTE_MS,
  };
}

/**
 * Parse a check/record argument into [{scope, key}, ...].
 * Accepts:
 *   "global" | "user:<id>" | "chat:<id>" | "<id>@g.us" | "<id>@s.whatsapp.net"
 *   { user, chat, global }  (global !== false => global bucket included)
 *   (key, scope)            explicit scope as 2nd argument
 */
function parseTargets(arg, scopeArg) {
  if (scopeArg !== undefined) {
    if (!SCOPES.includes(scopeArg)) {
      throw new TypeError(`protect-rate: unknown scope "${scopeArg}"`);
    }
    if (scopeArg === "global") return [{ scope: "global", key: "global" }];
    if (typeof arg !== "string" || !arg) {
      throw new TypeError(`protect-rate: ${scopeArg} key must be a non-empty string`);
    }
    return [{ scope: scopeArg, key: arg }];
  }

  if (typeof arg === "string") {
    if (!arg) throw new TypeError("protect-rate: key must be a non-empty string");
    if (arg === "global") return [{ scope: "global", key: "global" }];
    const m = /^(user|chat):(.+)$/.exec(arg);
    if (m) return [{ scope: m[1], key: m[2] }];
    if (arg.endsWith("@g.us")) return [{ scope: "chat", key: arg }];
    // @s.whatsapp.net, @lid, bare ids: treat as a user.
    return [{ scope: "user", key: arg }];
  }

  if (arg && typeof arg === "object") {
    // Reject typo'd keys ({usr: ...}) instead of silently skipping a limit.
    for (const k of Object.keys(arg)) {
      if (!["user", "chat", "global"].includes(k)) {
        throw new TypeError(`protect-rate: unknown option "${k}" (use user/chat/global)`);
      }
    }
    const targets = [];
    for (const scope of ["user", "chat"]) {
      const v = arg[scope];
      if (v === undefined || v === null || v === false) continue;
      if (typeof v !== "string" || !v) {
        throw new TypeError(`protect-rate: ${scope} must be a non-empty string`);
      }
      targets.push({ scope, key: v });
    }
    // An object naming neither user nor chat is almost certainly a bug;
    // global-only must be asked for explicitly with { global: true }.
    if (targets.length === 0 && arg.global !== true) {
      throw new TypeError(
        "protect-rate: specify user and/or chat (or {global:true} for pacing only)"
      );
    }
    if (arg.global !== false) targets.push({ scope: "global", key: "global" });
    return targets;
  }

  throw new TypeError("protect-rate: key must be a string or {user, chat} object");
}

function createRateLimiter(options = {}) {
  if (!options || typeof options !== "object") {
    throw new TypeError("protect-rate: options must be an object");
  }
  const now = typeof options.now === "function" ? options.now : Date.now;
  const config = {
    user: normalizeScopeConfig("user", options.user),
    chat: normalizeScopeConfig("chat", options.chat),
    global: normalizeScopeConfig("global", options.global),
  };
  const idlePruneMs = isPosFinite(options.idlePruneMs)
    ? options.idlePruneMs
    : DEFAULTS.idlePruneMs;
  const maxBucketsPerScope = isPosFinite(options.maxBucketsPerScope)
    ? Math.floor(options.maxBucketsPerScope)
    : DEFAULTS.maxBucketsPerScope;

  const buckets = { user: new Map(), chat: new Map(), global: new Map() };
  const counters = {
    checks: 0,
    records: 0, // successful consumes
    denied: 0, // check/record/tryAcquire calls refused
    deniedByScope: { user: 0, chat: 0, global: 0 },
  };
  let opsSincePrune = 0;

  function refill(bucket, cfg, t) {
    const elapsed = t - bucket.updatedAt;
    if (elapsed > 0) {
      bucket.tokens = Math.min(
        cfg.capacity,
        bucket.tokens + elapsed * cfg.refillPerMs
      );
      bucket.updatedAt = t;
    }
    return bucket;
  }

  function getBucket(scope, key, t) {
    const cfg = config[scope];
    const map = buckets[scope];
    let bucket = map.get(key);
    if (bucket) {
      // Touch for LRU order (Map preserves insertion order).
      map.delete(key);
      map.set(key, bucket);
      return refill(bucket, cfg, t);
    }
    bucket = { tokens: cfg.capacity, updatedAt: t, lastSeenAt: t };
    map.set(key, bucket);
    if (map.size > maxBucketsPerScope) {
      // Evict oldest-idle entries (front of map), never the new one.
      for (const k of map.keys()) {
        if (map.size <= maxBucketsPerScope) break;
        if (k !== key) map.delete(k);
      }
    }
    return bucket;
  }

  function prune(t = now()) {
    let removed = 0;
    for (const scope of SCOPES) {
      const cfg = config[scope];
      if (!cfg) continue;
      for (const [key, bucket] of buckets[scope]) {
        refill(bucket, cfg, t);
        if (
          bucket.tokens >= cfg.capacity &&
          t - bucket.lastSeenAt >= idlePruneMs
        ) {
          buckets[scope].delete(key);
          removed++;
        }
      }
    }
    opsSincePrune = 0;
    return removed;
  }

  function maybePrune(t) {
    if (++opsSincePrune >= 500) prune(t);
  }

  /**
   * Core evaluation. consume=false -> peek; consume=true -> atomic take.
   * Disabled scopes are skipped (reported as allowed, no bucket).
   */
  function evaluate(arg, opts, consume) {
    const { scope: scopeArg, cost = 1 } = opts || {};
    if (!isPosFinite(cost)) {
      throw new TypeError("protect-rate: cost must be a positive number");
    }
    const targets = parseTargets(arg, scopeArg).filter((t) => config[t.scope]);
    const t = now();
    maybePrune(t);

    const detail = {};
    const remaining = {};
    let allowed = true;
    let limitedBy = null;
    let retryAfterMs = 0;
    let reason = null;

    const resolved = targets.map(({ scope, key }) => {
      const cfg = config[scope];
      const bucket = getBucket(scope, key, t);
      bucket.lastSeenAt = t;
      let wait = 0;
      if (cost > cfg.capacity) {
        wait = Infinity;
      } else if (bucket.tokens < cost) {
        wait = Math.ceil((cost - bucket.tokens) / cfg.refillPerMs);
      }
      if (wait > 0) {
        allowed = false;
        if (wait >= retryAfterMs) {
          retryAfterMs = wait;
          limitedBy = scope;
          reason = cost > cfg.capacity ? "cost_exceeds_capacity" : "rate_limited";
        }
      }
      return { scope, key, cfg, bucket, wait };
    });

    if (allowed && consume) {
      for (const r of resolved) r.bucket.tokens -= cost;
    }

    for (const r of resolved) {
      detail[r.scope] = {
        tokens: Math.round(r.bucket.tokens * 100) / 100,
        capacity: r.cfg.capacity,
        refillPerMinute: r.cfg.refillPerMinute,
        retryAfterMs: r.wait === Infinity ? null : r.wait,
      };
      remaining[r.scope] = Math.floor(r.bucket.tokens);
    }

    if (!consume) counters.checks++;
    if (allowed && consume) counters.records++;
    if (!allowed) {
      counters.denied++;
      if (limitedBy) counters.deniedByScope[limitedBy]++;
    }

    return {
      allowed,
      // Scope that refused (the one with the longest wait), else null.
      limitedBy,
      reason,
      // Ms until `cost` tokens are available; 0 if allowed,
      // null if cost can never fit the bucket capacity.
      retryAfterMs: allowed ? 0 : retryAfterMs === Infinity ? null : retryAfterMs,
      // Whole tokens left per scope: current value for check(),
      // post-consume value for record()/tryAcquire().
      remaining,
      buckets: detail,
    };
  }

  /** Peek: would a send be allowed right now? Consumes nothing. */
  function check(arg, opts) {
    return evaluate(arg, opts, false);
  }

  /** Consume tokens atomically across all named buckets. */
  function record(arg, opts) {
    return evaluate(arg, opts, true);
  }

  /** check + record in one step. Preferred gate before sending. */
  function tryAcquire(arg, opts) {
    return evaluate(arg, opts, true);
  }

  /**
   * reset()            -> clear every bucket and counter
   * reset("user:<id>") / reset({user, chat}) / reset("global")
   *                    -> clear only those buckets (global only if named:
   *                       object form here does NOT imply global)
   * Returns number of buckets removed.
   */
  function reset(arg, scopeArg) {
    if (arg === undefined) {
      let n = 0;
      for (const scope of SCOPES) {
        n += buckets[scope].size;
        buckets[scope].clear();
      }
      counters.checks = 0;
      counters.records = 0;
      counters.denied = 0;
      counters.deniedByScope = { user: 0, chat: 0, global: 0 };
      return n;
    }
    let targets;
    if (arg && typeof arg === "object" && scopeArg === undefined) {
      targets = parseTargets({ ...arg, global: arg.global === true ? true : false });
    } else {
      targets = parseTargets(arg, scopeArg);
    }
    let n = 0;
    for (const { scope, key } of targets) {
      if (buckets[scope].delete(key)) n++;
    }
    return n;
  }

  /** Counts and config only — never dumps user/chat keys. */
  function stats() {
    const t = now();
    const scopeStats = {};
    for (const scope of SCOPES) {
      const cfg = config[scope];
      scopeStats[scope] = cfg
        ? {
            enabled: true,
            capacity: cfg.capacity,
            refillPerMinute: cfg.refillPerMinute,
            buckets: buckets[scope].size,
          }
        : { enabled: false, buckets: 0 };
    }
    if (config.global) {
      const g = buckets.global.get("global");
      scopeStats.global.tokens = g
        ? Math.round(refill(g, config.global, t).tokens * 100) / 100
        : config.global.capacity;
    }
    return {
      scopes: scopeStats,
      counters: {
        ...counters,
        deniedByScope: { ...counters.deniedByScope },
      },
    };
  }

  return { check, record, tryAcquire, reset, stats, prune, config };
}

// Default singleton, optionally tuned via env (positive numbers only):
//   PROTECT_RATE_USER_PER_MIN, PROTECT_RATE_CHAT_PER_MIN,
//   PROTECT_RATE_GLOBAL_PER_MIN  (refill/min; burst capacity unchanged)
function envPerMinute(name, scope) {
  const v = Number(process.env[name]);
  return isPosFinite(v)
    ? { capacity: DEFAULTS[scope].capacity, refillPerMinute: v }
    : undefined;
}

const defaultLimiter = createRateLimiter({
  user: envPerMinute("PROTECT_RATE_USER_PER_MIN", "user"),
  chat: envPerMinute("PROTECT_RATE_CHAT_PER_MIN", "chat"),
  global: envPerMinute("PROTECT_RATE_GLOBAL_PER_MIN", "global"),
});

module.exports = {
  check: defaultLimiter.check,
  record: defaultLimiter.record,
  tryAcquire: defaultLimiter.tryAcquire,
  reset: defaultLimiter.reset,
  stats: defaultLimiter.stats,
  prune: defaultLimiter.prune,
  createRateLimiter,
  DEFAULTS,
};
