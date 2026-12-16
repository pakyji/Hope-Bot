"use strict";
/**
 * protect-cooldown.js — ban-protection agent 3/12: COOLDOWNS / ANTI-SPAM
 *
 * Per-user per-command cooldowns (heavy commands longer), duplicate-message
 * suppression, and spam-burst detection with escalating mute windows.
 * Pure in-memory, zero dependencies, no timers (lazy pruning), injectable
 * clock (`now` in ms) so it is fully unit-testable.
 *
 * INTEGRATION (caller decides; this module sends nothing itself):
 *   const protect = require("./utils/protect-cooldown");
 *   // Call ONLY for messages the bot is about to act on / reply to
 *   // (a command, an @mention, a "gay" trigger) — not every group message,
 *   // or normal chatter would count toward the burst limit.
 *   const verdict = protect.check({
 *     userId: senderJid,          // participant JID in groups, remoteJid in DM
 *     chatId: remoteJid,          // scopes duplicate detection per chat
 *     command: "song",            // null/omitted => plain message / AI reply
 *     text: rawText,              // for duplicate suppression
 *     isOwner, isAdmin,           // either true => full bypass (exempt)
 *   });
 *   if (!verdict.allowed) return; // silently drop; optionally tell the user
 *                                 // once: `wait ${Math.ceil(verdict.retryAfterMs/1000)}s`
 *                                 // (replying to every blocked spam msg defeats the purpose)
 *
 * check() is atomic: an allowed verdict records the cooldown + duplicate
 * fingerprint; a blocked verdict records only a burst attempt (so hammering
 * through a cooldown escalates to a mute). Blocked attempts never extend a
 * cooldown, a duplicate window, or an active mute.
 */
const crypto = require("crypto");

// ---------------------------------------------------------------- tiers ----
// Light = default. Medium = AI / search / text-gen (API cost + reply spam).
// Heavy = media download/generation. Critical = mass-send / call / huge files
// (highest WhatsApp ban risk). Names match commands/*.js in this repo.
const MEDIUM_COMMANDS = [
  "ai", "ask", "search", "research", "summarize", "translate", "weather",
  "lyrics", "wikipedia", "ytsearch", "ytinfo", "define", "explain",
  "explaincode", "coder", "generatecode", "fixbug", "brainstorm", "quizai",
  "mathai", "character", "director", "screenplay", "story", "storyboard",
  "plot", "documentary", "proofread", "rewrite", "fancytext", "textstyle",
  "roast", "compliment", "quote", "fact", "joke", "riddle", "trivia",
  "vision", "mediainfo", "stickerinfo", "github", "npm", "api", "shorturl",
  "qr", "readqr", "calc", "meme", "currency",
];
const HEAVY_COMMANDS = [
  "song", "play", "ytmp3", "video", "tiktok", "instagram", "facebook",
  "spotify", "reel", "sticker", "gif", "image", "imagine", "genimage",
  "tts", "voice", "removebg", "tovideo", "toimg", "tourl", "file",
  "pinterest", "publicvideo", "screenshot", "take", "autotranslate", "text2voice", "translatevoice", "qawwali", "thumbnail", "welcomecard", "menu", "help", "commands", "tag", "kick", "add", "promote", "demote", "ban", "setname", "setdesc", "setdp", "revoke",
];
const CRITICAL_COMMANDS = [
  "broadcast", "tagall", "hidetag", "channel", "call", "voicezip",
  "ytmp4", "gifmaker", "backup", "install", "update", "restart", "forceupdate", "autoupdate",
];

const DEFAULTS = Object.freeze({
  // Cooldown tiers (ms). Light matches package.json spamCooldownSeconds: 3.
  cooldownMs: 3_000,          // light / unknown command / plain message
  mediumCooldownMs: 10_000,
  heavyCooldownMs: 30_000,
  criticalCooldownMs: 60_000,
  commandCooldowns: {},       // per-command override, e.g. { song: 45_000 }
  extraMediumCommands: [],
  extraHeavyCommands: [],
  extraCriticalCommands: [],
  // Duplicate suppression: same normalized text, same user, same chat.
  duplicateWindowMs: 15_000,
  // Burst: more than burstLimit bot-triggering attempts inside the window
  // (allowed + cooldown/duplicate-blocked all count) => strike + mute.
  burstLimit: 10,
  burstWindowMs: 10_000,
  // Escalating mute per strike; last value is the cap for further strikes.
  muteWindowsMs: [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000],
  strikeDecayMs: 24 * 60 * 60_000, // strikes forgotten after 24h clean
  // Memory bounds.
  maxUsers: 10_000,
  pruneIntervalMs: 60_000,
});

// ------------------------------------------------------------- helpers ----
function normalizeUserId(userId) {
  if (userId == null) return "";
  // "92311...:4@s.whatsapp.net" (device JID) -> "92311...@s.whatsapp.net"
  return String(userId).trim().toLowerCase().replace(/:\d+(?=@)/, "");
}
function normalizeCommand(command) {
  if (command == null) return "__message";
  const c = String(command).trim().toLowerCase().replace(/^[.,/!#]+/, "").split(/\s+/)[0];
  return c || "__message";
}
function normalizeText(text) {
  if (text == null) return "";
  return String(text)
    .replace(/[​-‍﻿]/g, "") // zero-width chars
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
function fingerprint(chatId, normalized) {
  return crypto.createHash("sha256")
    .update(`${chatId || ""}\n${normalized}`).digest("hex").slice(0, 24);
}
function positive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// --------------------------------------------------------------- guard ----
function createGuard(userConfig = {}) {
  const config = { ...DEFAULTS, ...userConfig };
  config.commandCooldowns = { ...(userConfig.commandCooldowns || {}) };
  config.muteWindowsMs = Array.isArray(userConfig.muteWindowsMs) && userConfig.muteWindowsMs.length
    ? userConfig.muteWindowsMs.map((v) => positive(v, DEFAULTS.muteWindowsMs[0]))
    : [...DEFAULTS.muteWindowsMs];

  const tiers = new Map(); // command -> "medium" | "heavy" | "critical"
  for (const c of [...MEDIUM_COMMANDS, ...(config.extraMediumCommands || [])]) tiers.set(normalizeCommand(c), "medium");
  for (const c of [...HEAVY_COMMANDS, ...(config.extraHeavyCommands || [])]) tiers.set(normalizeCommand(c), "heavy");
  for (const c of [...CRITICAL_COMMANDS, ...(config.extraCriticalCommands || [])]) tiers.set(normalizeCommand(c), "critical");

  const users = new Map(); // userId -> record
  const counters = { allowed: 0, cooldown: 0, duplicate: 0, burst: 0, muted: 0, exempt: 0, noUserId: 0 };
  let lastPruneAt = 0;

  function tierFor(command) {
    return tiers.get(normalizeCommand(command)) || "light";
  }
  function cooldownFor(command) {
    const cmd = normalizeCommand(command);
    const override = config.commandCooldowns[cmd];
    if (override != null) return Math.max(0, Number(override) || 0);
    switch (tierFor(cmd)) {
      case "medium": return positive(config.mediumCooldownMs, DEFAULTS.mediumCooldownMs);
      case "heavy": return positive(config.heavyCooldownMs, DEFAULTS.heavyCooldownMs);
      case "critical": return positive(config.criticalCooldownMs, DEFAULTS.criticalCooldownMs);
      default: return positive(config.cooldownMs, DEFAULTS.cooldownMs);
    }
  }

  function record(userId, now) {
    let u = users.get(userId);
    if (!u) {
      u = {
        commands: new Map(),   // command -> last allowed at
        duplicates: new Map(), // fingerprint -> first seen at
        attempts: [],          // burst-window timestamps
        strikes: 0, lastStrikeAt: 0, muteUntil: 0, lastSeenAt: now,
      };
      users.set(userId, u);
    }
    u.lastSeenAt = now;
    return u;
  }
  function effectiveStrikes(u, now) {
    if (u.strikes > 0 && now - u.lastStrikeAt > positive(config.strikeDecayMs, DEFAULTS.strikeDecayMs)) return 0;
    return u.strikes;
  }

  function prune(now = Date.now()) {
    let removedUsers = 0;
    for (const [id, u] of users) {
      for (const [cmd, at] of u.commands) if (now - at >= cooldownFor(cmd)) u.commands.delete(cmd);
      const dupWindow = positive(config.duplicateWindowMs, DEFAULTS.duplicateWindowMs);
      for (const [fp, at] of u.duplicates) if (now - at >= dupWindow) u.duplicates.delete(fp);
      const burstWindow = positive(config.burstWindowMs, DEFAULTS.burstWindowMs);
      u.attempts = u.attempts.filter((t) => now - t < burstWindow);
      const idle = u.commands.size === 0 && u.duplicates.size === 0 && u.attempts.length === 0;
      // Keep the record while muted or while strikes are still remembered,
      // otherwise escalation would reset just because the user went quiet.
      if (idle && now >= u.muteUntil && effectiveStrikes(u, now) === 0) {
        users.delete(id); removedUsers++;
      }
    }
    // Hard cap: evict least-recently-seen non-muted users.
    const cap = positive(config.maxUsers, DEFAULTS.maxUsers);
    if (users.size > cap) {
      const sorted = [...users.entries()].sort((a, b) => a[1].lastSeenAt - b[1].lastSeenAt);
      for (const [id, u] of sorted) {
        if (users.size <= cap) break;
        if (now < u.muteUntil) continue;
        users.delete(id); removedUsers++;
      }
    }
    lastPruneAt = now;
    return { removedUsers, trackedUsers: users.size };
  }
  function maybePrune(now) {
    if (now - lastPruneAt >= positive(config.pruneIntervalMs, DEFAULTS.pruneIntervalMs)) prune(now);
  }

  /**
   * Main entry. Input: { userId, chatId, command, text, now,
   *   isOwner, isAdmin, exempt, cooldownMs (per-call override),
   *   skipCooldown, skipDuplicate, skipBurst }
   * Returns { allowed, reason, retryAfterMs, userId, command, tier,
   *   cooldownMs, strikes, muteUntil, muteMs }.
   * reason: null | "cooldown" | "duplicate" | "burst" | "muted" | "exempt" | "no-user-id"
   */
  function check(input = {}) {
    const now = Number.isFinite(input.now) ? input.now : Date.now();
    const userId = normalizeUserId(input.userId ?? input.sender ?? input.jid);
    const command = normalizeCommand(input.command);
    const tier = tierFor(command);
    const cooldownMs = input.cooldownMs != null
      ? Math.max(0, Number(input.cooldownMs) || 0) : cooldownFor(command);
    const base = { userId, command, tier, cooldownMs, strikes: 0, muteUntil: 0, muteMs: 0 };

    if (input.exempt || input.isOwner || input.isAdmin) {
      counters.exempt++;
      return { ...base, allowed: true, reason: "exempt", retryAfterMs: 0 };
    }
    if (!userId) { // cannot attribute => fail open, caller must pass sender
      counters.noUserId++;
      return { ...base, allowed: true, reason: "no-user-id", retryAfterMs: 0 };
    }

    maybePrune(now);
    const u = record(userId, now);
    base.strikes = effectiveStrikes(u, now);
    base.muteUntil = u.muteUntil;

    // 1) Active mute: drop silently, never extend it.
    if (now < u.muteUntil) {
      counters.muted++;
      return { ...base, allowed: false, reason: "muted", retryAfterMs: u.muteUntil - now };
    }

    // 2) Burst: count this attempt (even if later blocked below).
    if (!input.skipBurst) {
      const windowMs = positive(config.burstWindowMs, DEFAULTS.burstWindowMs);
      u.attempts = u.attempts.filter((t) => now - t < windowMs);
      u.attempts.push(now);
      if (u.attempts.length > positive(config.burstLimit, DEFAULTS.burstLimit)) {
        u.strikes = effectiveStrikes(u, now) + 1;
        u.lastStrikeAt = now;
        const idx = Math.min(u.strikes - 1, config.muteWindowsMs.length - 1);
        u.muteUntil = now + config.muteWindowsMs[idx];
        u.attempts = []; // fresh window after the mute
        counters.burst++;
        return {
          ...base, allowed: false, reason: "burst",
          retryAfterMs: config.muteWindowsMs[idx],
          strikes: u.strikes, muteUntil: u.muteUntil, muteMs: config.muteWindowsMs[idx],
        };
      }
    }

    // 3) Duplicate: identical normalized text in same chat within window.
    const normalized = normalizeText(input.text);
    let fp = null;
    if (!input.skipDuplicate && normalized) {
      fp = fingerprint(input.chatId ? String(input.chatId).toLowerCase() : "", normalized);
      const windowMs = positive(config.duplicateWindowMs, DEFAULTS.duplicateWindowMs);
      const firstAt = u.duplicates.get(fp);
      if (firstAt != null && now - firstAt < windowMs) {
        counters.duplicate++;
        return { ...base, allowed: false, reason: "duplicate", retryAfterMs: windowMs - (now - firstAt) };
      }
    }

    // 4) Per-user per-command cooldown (from last ALLOWED use).
    if (!input.skipCooldown && cooldownMs > 0) {
      const lastAt = u.commands.get(command);
      if (lastAt != null && now - lastAt < cooldownMs) {
        counters.cooldown++;
        return { ...base, allowed: false, reason: "cooldown", retryAfterMs: cooldownMs - (now - lastAt) };
      }
    }

    // Allowed: record cooldown + duplicate fingerprint.
    if (!input.skipCooldown) u.commands.set(command, now);
    if (fp) u.duplicates.set(fp, now);
    counters.allowed++;
    return { ...base, allowed: true, reason: null, retryAfterMs: 0 };
  }

  // ------------------------------------------------------ granular API ----
  /** Non-mutating cooldown peek. */
  function peekCooldown(userId, command, now = Date.now()) {
    const id = normalizeUserId(userId);
    const cmd = normalizeCommand(command);
    const cooldownMs = cooldownFor(cmd);
    const lastAt = users.get(id)?.commands.get(cmd) ?? null;
    const retryAfterMs = lastAt == null ? 0 : Math.max(0, cooldownMs - (now - lastAt));
    return { allowed: retryAfterMs === 0, retryAfterMs, cooldownMs, tier: tierFor(cmd), command: cmd, lastAt };
  }
  /** Non-mutating duplicate peek. */
  function isDuplicate(userId, text, opts = {}) {
    const now = Number.isFinite(opts.now) ? opts.now : Date.now();
    const normalized = normalizeText(text);
    if (!normalized) return false;
    const fp = fingerprint(opts.chatId ? String(opts.chatId).toLowerCase() : "", normalized);
    const firstAt = users.get(normalizeUserId(userId))?.duplicates.get(fp);
    return firstAt != null && now - firstAt < positive(config.duplicateWindowMs, DEFAULTS.duplicateWindowMs);
  }
  function isMuted(userId, now = Date.now()) {
    const u = users.get(normalizeUserId(userId));
    return !!u && now < u.muteUntil;
  }
  function getStatus(userId, now = Date.now()) {
    const id = normalizeUserId(userId);
    const u = users.get(id);
    if (!u) return { userId: id, tracked: false, muted: false, muteUntil: 0, retryAfterMs: 0, strikes: 0, attemptsInWindow: 0 };
    const windowMs = positive(config.burstWindowMs, DEFAULTS.burstWindowMs);
    return {
      userId: id, tracked: true,
      muted: now < u.muteUntil, muteUntil: u.muteUntil,
      retryAfterMs: Math.max(0, u.muteUntil - now),
      strikes: effectiveStrikes(u, now),
      attemptsInWindow: u.attempts.filter((t) => now - t < windowMs).length,
      cooldowns: Object.fromEntries([...u.commands].map(([c, at]) => [c, Math.max(0, cooldownFor(c) - (now - at))])),
    };
  }
  /** Manual mute (e.g. admin command). durationMs omitted => next escalation step. */
  function muteUser(userId, durationMs, now = Date.now()) {
    const id = normalizeUserId(userId);
    if (!id) return null;
    const u = record(id, now);
    u.strikes = effectiveStrikes(u, now) + 1;
    u.lastStrikeAt = now;
    const idx = Math.min(u.strikes - 1, config.muteWindowsMs.length - 1);
    const ms = durationMs != null ? Math.max(0, Number(durationMs) || 0) : config.muteWindowsMs[idx];
    u.muteUntil = Math.max(u.muteUntil, now + ms);
    u.attempts = [];
    return getStatus(id, now);
  }
  function unmuteUser(userId) {
    const u = users.get(normalizeUserId(userId));
    if (u) { u.muteUntil = 0; u.attempts = []; }
    return !!u;
  }
  function resetUser(userId) { return users.delete(normalizeUserId(userId)); }
  function resetAll() { users.clear(); for (const k of Object.keys(counters)) counters[k] = 0; }
  function configure(partial = {}) {
    Object.assign(config, partial);
    if (partial.commandCooldowns) config.commandCooldowns = { ...partial.commandCooldowns };
    if (Array.isArray(partial.muteWindowsMs) && partial.muteWindowsMs.length) {
      config.muteWindowsMs = partial.muteWindowsMs.map((v) => positive(v, DEFAULTS.muteWindowsMs[0]));
    }
    for (const c of partial.extraMediumCommands || []) tiers.set(normalizeCommand(c), "medium");
    for (const c of partial.extraHeavyCommands || []) tiers.set(normalizeCommand(c), "heavy");
    for (const c of partial.extraCriticalCommands || []) tiers.set(normalizeCommand(c), "critical");
    return getConfig();
  }
  function getConfig() {
    return {
      ...config,
      commandCooldowns: { ...config.commandCooldowns },
      muteWindowsMs: [...config.muteWindowsMs],
    };
  }
  function stats(now = Date.now()) {
    let mutedUsers = 0;
    for (const u of users.values()) if (now < u.muteUntil) mutedUsers++;
    return { trackedUsers: users.size, mutedUsers, ...counters };
  }

  return {
    check,
    tryAcquire: check, // alias
    peekCooldown, isDuplicate, isMuted, getStatus,
    muteUser, unmuteUser, resetUser, resetAll,
    configure, getConfig, stats, prune, tierFor, cooldownFor,
  };
}

// Default shared instance (what index.js/autoReply.js should require).
const guard = createGuard();

module.exports = {
  ...guard,
  guard,
  createGuard,
  DEFAULTS,
  MEDIUM_COMMANDS, HEAVY_COMMANDS, CRITICAL_COMMANDS,
  normalizeUserId, normalizeCommand, normalizeText,
};
