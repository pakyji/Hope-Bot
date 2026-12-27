// autoReply.js — GAY auto-reply for the community WhatsApp group.
//
// Listens for incoming group messages and answers them with the AI combo
// in aiCombo.js (Meta first, NVIDIA as fallback). Only replies in
// allow-listed groups, only when enabled, and never without an API key.
// It does NOT answer every message — only when it is addressed: someone
// pings (mentions) it, calls it "gay" by name, or replies to one of its
// own messages. Every answer is a QUOTED reply to the message it answers
// and @-mentions the person it is answering.
// Only commands (.ping, .muse) are skipped here because the command
// handler answers those.
//
// Config (config.json):
//   "autoReply": { "enabled": true, "groups": ["the community"] }
// Env overrides (env wins over config):
//   AUTO_REPLY=true|false        enable/disable auto-reply
//   AUTO_REPLY_GROUPS="the community"   comma-separated group JIDs or names
//   AI_API_KEY / AI_API_BASE_URL / AI_MODEL           primary (Meta)
//   AI_API_KEY_2 / AI_API_BASE_URL_2 / AI_MODEL_2     fallback (NVIDIA)
//
// No real keys or phone numbers belong in this file — everything comes
// from env vars or config.json.

const fs = require("node:fs");
const path = require("node:path");
const { agentReply } = require("./agent");
const { tryNaturalDispatch } = require("./natural");
const botchat = require("./botchat");

const DEFAULT_MODEL = "muse-spark-1.3";

const REPLY_COOLDOWN_MS = 2000;      // min gap between two auto-replies in one group (was 5000 — user wants fast replies)
const GROUP_META_TTL_MS = 60 * 60 * 1000;

const groupMetaCache = new Map();    // jid -> { subject, fetchedAt }
const lastReplyAt = new Map();       // jid -> timestamp
const announcedGroups = new Set();   // jids already logged as active
let warnedNoKey = false;

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
function loadAutoReplyConfig() {
    try {
        const configPath = path.join(__dirname, "config.json");
        if (fs.existsSync(configPath)) {
            const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
            return config.autoReply || {};
        }
    } catch (e) {
        console.error("[auto-reply] Error reading config.json:", e.message);
    }
    return {};
}

// HARD OFF (owner order 2026-12-27: "auto reply off karo").
// Text auto-reply stays off regardless of env/config. Image auto
// reply (auto-sticker/OCR in index.js) is a separate path and stays ON.
// Re-enable: remove this constant's early return and redeploy.
const AUTO_REPLY_HARD_OFF = true;
function isAutoReplyEnabled(cfg) {
    if (AUTO_REPLY_HARD_OFF) return false;
    if (process.env.AUTO_REPLY !== undefined) {
        return String(process.env.AUTO_REPLY).toLowerCase() === "true";
    }
    return cfg.enabled === true;
}

function getAllowedGroups(cfg) {
    if (process.env.AUTO_REPLY_GROUPS) {
        return process.env.AUTO_REPLY_GROUPS.split(",").map((s) => s.trim()).filter(Boolean);
    }
    if (Array.isArray(cfg.groups)) return cfg.groups.filter(Boolean);
    return [];
}

function getAutoReplyStatus() {
    const cfg = loadAutoReplyConfig();
    const enabled = isAutoReplyEnabled(cfg);
    const groups = getAllowedGroups(cfg);
    const hasKey = !!process.env.AI_API_KEY || !!process.env.AI_API_KEY_2;
    if (!enabled) return "[auto-reply] OFF — set AUTO_REPLY=true or config autoReply.enabled to enable it.";
    if (!hasKey) return "[auto-reply] OFF — no AI API key is set, so no replies will be sent.";
    if (!groups.length) return "[auto-reply] ON but no groups allow-listed — set AUTO_REPLY_GROUPS or config autoReply.groups.";
    return `[auto-reply] ON for groups: ${groups.join(", ")} (model: ${process.env.AI_MODEL || DEFAULT_MODEL}) — answers only when pinged, called "gay", or replied to.`;
}

// ---------------------------------------------------------------------------
// Matching helpers
// ---------------------------------------------------------------------------
// Decorative Unicode letters the group subject uses (small caps, phonetic
// letters, mathematical bold) — NFKD does not fold these to ASCII, so map
// them by hand before comparing names.
const DECORATIVE_LETTER_MAP = {
    "ᴀ": "a", "ʙ": "b", "ᴄ": "c", "ᴅ": "d", "ᴇ": "e", "ɢ": "g", "ʜ": "h",
    "ɪ": "i", "ᴊ": "j", "ᴋ": "k", "ʟ": "l", "ᴍ": "m", "ɴ": "n", "ᴏ": "o",
    "ᴘ": "p", "ʀ": "r", "ᴛ": "t", "ᴜ": "u", "ᴠ": "v", "ᴡ": "w", "ʏ": "y",
    "ᴢ": "z", "ɛ": "e", "ɘ": "e", "ɜ": "e", "ɞ": "e", "ɑ": "a", "ɒ": "o",
    "ɔ": "o", "ɤ": "o", "ɨ": "i", "ʉ": "u", "ɯ": "m", "ɵ": "o", "ʃ": "s",
    "ʒ": "z", "ɣ": "y", "ʂ": "s", "ʈ": "t", "ɖ": "d", "ɳ": "n", "ɭ": "l",
    "ʐ": "z", "ɟ": "j", "ʝ": "j", "ɡ": "g", "ʔ": "",
    "𝐀": "a", "𝐁": "b", "𝐂": "c", "𝐃": "d", "𝐄": "e", "𝐅": "f", "𝐆": "g",
    "𝐇": "h", "𝐈": "i", "𝐉": "j", "𝐊": "k", "𝐋": "l", "𝐌": "m", "𝐍": "n",
    "𝐎": "o", "𝐏": "p", "𝐐": "q", "𝐑": "r", "𝐒": "s", "𝐓": "t", "𝐔": "u",
    "𝐕": "v", "𝐖": "w", "𝐗": "x", "𝐘": "y", "𝐙": "z",
    "𝐚": "a", "𝐛": "b", "𝐜": "c", "𝐝": "d", "𝐞": "e", "𝐟": "f", "𝐠": "g",
    "𝐡": "h", "𝐢": "i", "𝐣": "j", "𝐤": "k", "𝐥": "l", "𝐦": "m", "𝐧": "n",
    "𝐨": "o", "𝐩": "p", "𝐪": "q", "𝐫": "r", "𝐬": "s", "𝐭": "t", "𝐮": "u",
    "𝐯": "v", "𝐰": "w", "𝐱": "x", "𝐲": "y", "𝐳": "z",
};

// Normalize a group name for comparison: folds fancy unicode (e.g. mathematical
// bold letters in "the community"), strips accents, lowercases, keeps letters/digits.
function normalizeGroupName(name) {
    const folded = String(name || "").split("").map((ch) => DECORATIVE_LETTER_MAP[ch] || ch).join("");
    return folded
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

async function getGroupSubject(sock, jid) {
    const cached = groupMetaCache.get(jid);
    if (cached && Date.now() - cached.fetchedAt < GROUP_META_TTL_MS) {
        return cached.subject;
    }
    try {
        const meta = await sock.groupMetadata(jid);
        const subject = meta && meta.subject ? meta.subject : "";
        groupMetaCache.set(jid, { subject, fetchedAt: Date.now() });
        return subject;
    } catch (_e) {
        return "";
    }
}

async function isAllowedGroup(sock, jid, cfg) {
    const allowed = getAllowedGroups(cfg);
    if (!allowed.length) return false;
    // Exact JID match (most reliable — add the group JID to the allow-list once known).
    if (allowed.includes(jid)) return true;
    // Name match (normalized, so decorative unicode in the group subject still matches).
    const subject = await getGroupSubject(sock, jid);
    if (!subject) return false;
    const normalizedSubject = normalizeGroupName(subject);
    if (!normalizedSubject) return false;
    return allowed.some((entry) => normalizeGroupName(entry) === normalizedSubject);
}

function isCommandLike(text, cfg) {
    const trimmed = text.trim();
    const prefixes = [".", ","];
    if (cfg && cfg.prefix) prefixes.push(cfg.prefix);
    return prefixes.some((p) => p && trimmed.startsWith(p));
}

function isCoolingDown(jid) {
    const last = lastReplyAt.get(jid) || 0;
    return Date.now() - last < REPLY_COOLDOWN_MS;
}

// ---------------------------------------------------------------------------
// Quoted replies — every answer is a QUOTED reply to the message it
// answers ({ quoted: msg }), so it shows as "Reply to message" in
// WhatsApp. No @-mention: the user asked for quoted replies without
// mentions (the mention feature was removed 2026-11-12).
// ---------------------------------------------------------------------------
// IDs of messages the bot itself sent (auto-replies and .muse answers),
// so a reply to any of them is recognised as "reply to the bot" even if
// the bot's LID is not in the auth state. Capped to the most recent 200.
// Persisted to data/sentMessageIds.json so replies to messages sent
// before a restart are still recognised (the in-memory Set used to be
// wiped on every restart, breaking "reply to the bot" until the bot
// sent a fresh message).
const botSentMessageIds = new Set();
const MAX_TRACKED_SENT_IDS = 200;
const SENT_IDS_FILE = path.join(__dirname, "data", "sentMessageIds.json");

function loadSentMessageIds() {
    try {
        if (!fs.existsSync(SENT_IDS_FILE)) return;
        const arr = JSON.parse(fs.readFileSync(SENT_IDS_FILE, "utf8"));
        if (Array.isArray(arr)) {
            for (const id of arr.slice(-MAX_TRACKED_SENT_IDS)) {
                if (typeof id === "string" && id) botSentMessageIds.add(id);
            }
        }
    } catch (_e) {}
}
loadSentMessageIds();

function saveSentMessageIds() {
    try {
        const dir = path.dirname(SENT_IDS_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(SENT_IDS_FILE, JSON.stringify([...botSentMessageIds].slice(-MAX_TRACKED_SENT_IDS)));
    } catch (_e) {}
}

function trackSentMessageId(sent) {
    try {
        const id = sent && sent.key && sent.key.id;
        if (!id) return;
        botSentMessageIds.add(id);
        if (botSentMessageIds.size > MAX_TRACKED_SENT_IDS) {
            botSentMessageIds.delete(botSentMessageIds.values().next().value);
        }
        saveSentMessageIds();
    } catch (_e) {}
}

async function replyQuoted(sock, msg, groupJid, replyText) {
    // Build the quoted message explicitly. The group has 24h disappearing
    // messages, so incoming `msg` is usually an ephemeralMessage wrapper.
    // Passing the raw wrapper as `quoted` made Baileys build a malformed
    // quote (or fail silently), so the bot's replies stopped showing as
    // "Reply to message". Unwrap to the inner content first, then quote
    // that with the original key — this is what Baileys needs.
    let quoted = msg;
    try {
        const m = msg && msg.message ? msg.message : {};
        const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m;
        if (inner && inner !== m) {
            quoted = { ...msg, message: inner };
        }
    } catch (_e) {}
    try {
        const sent = await sock.sendMessage(groupJid, { text: replyText }, { quoted });
        trackSentMessageId(sent);
        return sent;
    } catch (e) {
        // Quoted send failed (seen in the wild with ephemeral wrappers) —
        // log it and fall back to a plain send so the user still gets a
        // reply instead of silence. The quote is preferred, not required.
        console.error("[replyQuoted] quoted send failed, falling back to plain:", e.message);
        const sent = await sock.sendMessage(groupJid, { text: replyText });
        trackSentMessageId(sent);
        return sent;
    }
}

// ---------------------------------------------------------------------------
// When is the bot addressed? It only answers when someone pings (mentions)
// it, calls it "gay" by name, or replies to one of its own messages.
// It does NOT answer every plain message in the group.
// ---------------------------------------------------------------------------
function getContextInfo(msg) {
    try {
        const m = msg.message || {};
        const inner = m.ephemeralMessage?.message || m;
        const ext = inner.extendedTextMessage || m.extendedTextMessage;
        return ext?.contextInfo || null;
    } catch (_e) {
        return null;
    }
}

// Normalize a JID for comparison: lowercase, strip any device suffix
// (":12" in "<number>:12@s.whatsapp.net"), keep only the user-part.
// Mentions can arrive as a LID, a phone JID, or a device JID, so comparing
// normalized user-parts is what makes a ping match.
function normalizeJidForCompare(jid) {
    return String(jid || "").toLowerCase().split("@")[0].split(":")[0];
}

// The bot's LID in a group, from the group metadata: the participant whose
// phone number is the bot's own (OWNER_NUMBER). Cached per group, because
// groupMetadata is a network call. This is the reliable id for @-mentions,
// since groups use LIDs and sock.user.lid is not always populated.
const botLidByGroup = new Map();

async function getBotLidFromGroup(sock, groupJid) {
    if (botLidByGroup.has(groupJid)) return botLidByGroup.get(groupJid);
    let lid = null;
    try {
        const meta = await sock.groupMetadata(groupJid);
        const ownerNum = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
        const botParticipant = (meta.participants || []).find((p) => {
            const phone = String(p.phoneNumber || "").replace(/\D/g, "");
            return ownerNum && phone === ownerNum;
        });
        if (botParticipant) lid = botParticipant.id;
    } catch (_e) {}
    botLidByGroup.set(groupJid, lid);
    return lid;
}

async function getBotIds(sock, groupJid) {
    const ids = new Set();
    const add = (jid) => {
        if (!jid) return;
        const n = normalizeJidForCompare(jid);
        if (n) ids.add(n);
    };
    const user = sock && sock.user ? sock.user : {};
    add(user.id);
    add(user.lid);
    const owner = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
    if (owner) add(`${owner}@s.whatsapp.net`);
    if (groupJid) add(await getBotLidFromGroup(sock, groupJid));
    return ids;
}

async function isAddressedToBot(sock, msg, messageText, groupJid) {
    const text = String(messageText || "");
    // Called by name: "gay ..." (whole word, case-insensitive).
    if (/\b(?:hope|gay|g)\b/i.test(text)) return true;
    const ctx = getContextInfo(msg);
    if (!ctx) return false;
    const botIds = await getBotIds(sock, groupJid);
    const hasBotId = (jid) => jid && botIds.has(normalizeJidForCompare(jid));
    // Pinged (mentioned) with an @-mention.
    if (Array.isArray(ctx.mentionedJid) && ctx.mentionedJid.some(hasBotId)) return true;
    // Replied to one of the bot's messages (quoted sender is the bot).
    if (ctx.participant && hasBotId(ctx.participant)) return true;
    // Replied to a message the bot sent (tracked by message id).
    if (ctx.stanzaId && botSentMessageIds.has(ctx.stanzaId)) return true;
    return false;
}

// ---------------------------------------------------------------------------
// Chat API — the agent loop (tools + memory). One call per message; the
// agent decides whether a tool is needed and returns the final reply.
// ---------------------------------------------------------------------------
function quotedParticipant(msg) {
    try {
        const m = msg.message || {};
        const ext = m.extendedTextMessage || m.ephemeralMessage?.message?.extendedTextMessage;
        return ext?.contextInfo?.participant || null;
    } catch (_e) {
        return null;
    }
}

async function chatReply(sock, jid, pushName, messageText, quotedJid) {
    return agentReply(sock, jid, pushName, messageText, jid, quotedJid);
}

// ---------------------------------------------------------------------------
// Main entry — called from index.js for every non-command text message.
// Returns true when a reply was sent.
// ---------------------------------------------------------------------------
async function maybeAutoReply(sock, msg, { sender, messageText, isGroup }) {
    if (AUTO_REPLY_HARD_OFF) return false; // owner order 2026-12-27
    try {
        // Owner DM replies (numbers via env, never hardcode numbers).
        const DM_REPLY_NUMBERS = ["", "", ""];
        const key = msg.key || {};
        const dmDigits = [key.remoteJid, key.remoteJidAlt, key.participant, key.participantAlt]
            .map(j => String(j || "").split("@")[0].split(":")[0].replace(/\D/g, ""));
        const dmAllowed = !isGroup && dmDigits.some(d => DM_REPLY_NUMBERS.includes(d));
        if (!isGroup && !dmAllowed) return false;
        if (msg.key && msg.key.fromMe) return false; // never answer our own messages
        if (!messageText || !messageText.trim()) return false;

        // DEBUG (2026-11-14): log EVERY group message at entry, so a silent
        // bot shows whether messages arrive at all and which gate drops them.
        console.log(`[dbg-in] group=${sender} from=${msg.key?.participant || "?"} text="${String(messageText).slice(0, 60)}"`);
        try { const { getGroupSettings } = require("./utils/settings"); if (getGroupSettings(sender).autoReplyCmd === false) return false; } catch (_e) {}
        const cfg = loadAutoReplyConfig();
        if (!isAutoReplyEnabled(cfg)) { console.log("[dbg-in] autoReply DISABLED"); return false; }

        if (!process.env.AI_API_KEY && !process.env.AI_API_KEY_2) {
            if (!warnedNoKey) {
                warnedNoKey = true;
                console.log("[auto-reply] Enabled but no AI API key is set — auto-reply is silent.");
            }
            return false;
        }

        if (isCommandLike(messageText, cfg)) { console.log("[dbg-in] command-like, skip"); return false; }
        if (!dmAllowed && !(await isAllowedGroup(sock, sender, cfg))) { console.log("[dbg-in] group NOT allowed"); return false; }
        // Bot chat (GAY <-> ADI X): ADI X's messages are only answered
        // while a bot-chat session is active (loop guard), and a human
        // saying "gay adi se baat karo" starts a session.
        const participantJid = (msg.key && msg.key.participant) || sender;
        if (!dmAllowed && await botchat.isAdiXSender(sock, sender, participantJid)) {
            return await botchat.handleAdiXMessage(sock, msg, sender, participantJid, messageText.trim(), msg.pushName || "");
        }
        if (!dmAllowed && botchat.isBotChatTrigger(messageText)) {
            return await botchat.startBotChat(sock, sender);
        }
        // Only answer when the bot is actually addressed: pinged, called
        // "gay" by name, or replied to. Not every plain message.
        // DEBUG (2026-11-14): trace why replies are late/missing — log every
        // addressed check so a failed test shows exactly which gate blocked it.
        const ctxDbg = getContextInfo(msg) || {};
        const addressed = dmAllowed ? true : await isAddressedToBot(sock, msg, messageText.trim(), sender); // strangers DM: trigger required
        console.log(`[dbg] msg from ${msg.key?.participant || msg.key?.remoteJid || "?"} text="${String(messageText).slice(0, 60)}" stanzaId=${ctxDbg.stanzaId || "-"} participant=${ctxDbg.participant || "-"} addressed=${addressed}`);
        if (!addressed) return false;
        if (isCoolingDown(sender)) { console.log("[dbg] blocked by cooldown"); return false; }

        if (!announcedGroups.has(sender)) {
            announcedGroups.add(sender);
            const subject = await getGroupSubject(sock, sender);
            console.log(`[auto-reply] Active in group "${subject || sender}" (${sender})`);
        }

        // Natural-language agent: "gay weather London", "gay search ...",
        // "gay translate ..." — deterministic routing BEFORE the AI chat,
        // because the model's JSON tool-call path is unreliable. Anything
        // it cannot route falls through to the AI chat unchanged.
        if (await tryNaturalDispatch(sock, msg, sender, messageText.trim(), msg.pushName || "", replyQuoted)) {
            lastReplyAt.set(sender, Date.now());
            return true;
        }

        const t0 = Date.now();
        const reply = await chatReply(sock, sender, msg.pushName || "", messageText.trim().slice(0, 1000), quotedParticipant(msg));
        console.log(`[dbg] chatReply took ${Date.now() - t0}ms, reply=${reply ? reply.slice(0, 50) : "NULL"}`);
        if (!reply) return false;

        lastReplyAt.set(sender, Date.now());
        const sent = await replyQuoted(sock, msg, sender, reply);
        console.log(`[dbg] replyQuoted sent, id=${sent?.key?.id || "?"}`);
        return true;
    } catch (e) {
        console.error("[auto-reply] Error:", e.message);
        return false;
    }
}

module.exports = { maybeAutoReply, getAutoReplyStatus, isAllowedGroup, loadAutoReplyConfig, isAutoReplyEnabled, getAllowedGroups, replyQuoted, isAddressedToBot, trackSentMessageId };
