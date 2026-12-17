// telegramBridge.js — Hope Bot WhatsApp <-> Telegram bridge (same bot).
//
// Three Telegram bridge instances share this module. Primary mode is
// a BotFather badge bot per account (TELEGRAM_BOT_TOKEN for account
// 1, TELEGRAM_BOT_TOKEN_2 for account 2, TELEGRAM_BOT_TOKEN_3 for
// account 3): create the bot with
// @BotFather, put the token in the deployment env, add the bot to a
// Telegram group, and disable privacy mode in BotFather
// (/setprivacy -> Disable) or group messages will not relay.
// Own-account userbot mode stays as fallback when no bot token is
// set. TELEGRAM_MODE / TELEGRAM_MODE_2 / TELEGRAM_MODE_3 ("bot" or
// "userbot") forces one mode explicitly.
//  - Account 1: .t  (session utils/telegramSession.txt or
//    TELEGRAM_SESSION env, chat choice utils/telegramChat.json)
//  - Account 2: .t2 (session utils/telegramSession2.txt or
//    TELEGRAM_SESSION_2 env, chat choice utils/telegramChat2.json)
//  - Account 3: .t3 (session utils/telegramSession3.txt or
//    TELEGRAM_SESSION_3 env, chat choice utils/telegramChat3.json)
// Account 1 uses TELEGRAM_API_ID + TELEGRAM_API_HASH app
// credentials (from my.telegram.org). Accounts 2 and 3 can use
// their own TELEGRAM_API_ID_2 + TELEGRAM_API_HASH_2 /
// TELEGRAM_API_ID_3 + TELEGRAM_API_HASH_3 pairs; when neither
// suffixed value is set they fall back to account 1's pair.
// Setting only one half of a pair is an honest configuration
// error — a half credential is never mixed with another half.
// Login is owner-only from WhatsApp private chat:
// .t login <phone>, then .t code <code>, and
// .t password <2FA> if asked (same with .t2 / .t3). Old
// .telegram / .telegram2 names stay as hidden aliases in the
// loader (.telegram3 alias is the coordinator's to add).
// Session strings are gitignored, never logged, never in backups.
// The GramJS package is lazy-required, so a deployment without it
// (or without the env) stays idle and honest instead of crashing.
//
// Bot token wins over userbot env when both are configured, so
// adding a BotFather token switches the account to badge-bot mode
// even if TELEGRAM_API_ID/HASH are still set.
//
// WA -> Telegram: `.t <message>` / `.t2 <message>` /
// `.t3 <message>` posts to that account's chosen chat (each
// instance exports sendToTelegram(text); sendToTelegramAccount(n,
// text) at module level routes 1|2|3 for multi-send callers).
// Telegram -> WA: messages in the chosen chat relay to the
// community group, labelled Telegram, Telegram2 or Telegram3 —
// text plus media (stickers, photos, video/GIF, voice/audio,
// documents up to 16 MB; animated webm and tgs (lottie) stickers
// are converted to animated WebP, with an honest note only when
// conversion fails). Relay text /
// captions pass through utils/autoTranslate.js maybeTranslate(text)
// when that module exists; otherwise the original text relays.
// Loop guards are shared across all three accounts: a message any
// account sent, or a message already relayed by another account,
// never relays again.
// Never log the token, API hash, login code, password or session.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const bridgeEcho = require("./bridgeEcho");
const { getMainGroupJid } = require("./mainGroup");
// Relay target = main group (.setmain), env group as fallback.
function MAIN_GROUP_JID() { return getMainGroupJid(); }

const SEND_GAP_MS = 2000;          // pacing between WA -> Telegram sends
const SEND_CAP_PER_HOUR = 30;      // ban-protection caps (per account)
const RELAY_CAP_PER_HOUR = 30;
const RELAY_GAP_MS = 2000;         // pacing between media relays to WA
const MEDIA_CAP_BYTES = 16 * 1024 * 1024;   // WhatsApp media limit
const STICKER_DOWNLOAD_CAP = 25 * 1024 * 1024; // per-sticker download guard
const STICKER_SEND_CAP = 950 * 1024;        // hard cap, never send bigger
const STATIC_STICKER_CAP = 100 * 1024;      // WhatsApp static sticker limit
const ANIMATED_STICKER_CAP = 500 * 1024;    // WhatsApp animated sticker target
const MEDIA_DOWNLOAD_TIMEOUT_MS = 60000;
const LOGIN_CODE_CAP_PER_HOUR = 3; // code requests per hour (per account)
const LOGIN_TRIES_CAP = 5;         // wrong code/password tries per flow
const LOGIN_FLOW_TTL_MS = 10 * 60 * 1000;

// ---- shared across all three accounts ----
let sockRef = null;
let gramLoader = null;             // injectable for tests
let sharedSentIds = new Set();     // "chatId:messageId" any account sent
let sharedRelayedKeys = new Set(); // "chatId:messageId" already relayed to WA
let ownAccountIds = new Set();     // Telegram user ids of all own accounts
let sharedBotIds = new Set();      // Telegram user ids of all badge bots

// Optional relay translation: utils/autoTranslate.js is built in
// parallel and may not exist on a given deployment. Require it
// dynamically on each relay (a failed require is not cached, so
// the module is picked up once it lands) and fall back to the
// original text whenever it is absent or errors.
let autoTranslateOverride = null;  // injectable for tests
async function maybeTranslateText(text) {
    const original = String(text || "");
    if (!original.trim()) return original;
    try {
        let fn = autoTranslateOverride;
        if (!fn) {
            const mod = require("./autoTranslate");
            fn = mod && (mod.maybeTranslate || (typeof mod === "function" ? mod : null));
        }
        if (typeof fn !== "function") return original;
        const out = await fn(original);
        const translated = typeof out === "string" ? out : (out && typeof out.text === "string" ? out.text : "");
        return translated.trim() ? translated : original;
    } catch (e) {
        return original;
    }
}

function envApiId(name) {
    const n = Number(String(process.env[name] || "").trim());
    return Number.isInteger(n) && n > 0 ? n : 0;
}
function envApiHash(name) {
    return String(process.env[name] || "").trim();
}

function withinCap(times, cap) {
    const cutoff = Date.now() - 3600 * 1000;
    while (times.length && times[0] < cutoff) times.shift();
    return times.length < cap;
}

function trimSet(set, max) {
    if (set.size > max) return new Set([...set].slice(-Math.floor(max / 2)));
    return set;
}

// Animated Telegram stickers are webm; WhatsApp wants animated
// WebP (512x512, under ~1 MB). Convert with the bundled ffmpeg
// (system ffmpeg as fallback), stepping quality down until it
// fits. Returns null when conversion is impossible/too big —
// the caller then sends the webm as a gifPlayback video instead.
function ffmpegBin() {
    const bundled = path.join(__dirname, "..", "ffmpeg");
    try { fs.chmodSync(bundled, 0o755); } catch (e) {}
    return fs.existsSync(bundled) ? bundled : "ffmpeg";
}
function runFfmpeg(args, timeoutMs) {
    return new Promise((resolve, reject) => {
        execFile(ffmpegBin(), args, { timeout: timeoutMs || 60000 }, (err) => {
            if (err) return reject(err);
            resolve();
        });
    });
}
async function animatedToSticker(buffer, inExt) {
    const stamp = Date.now() + "-" + Math.floor(Math.random() * 1e6);
    const inPath = path.join(os.tmpdir(), "tg-sticker-" + stamp + "." + (inExt || "webm"));
    const outs = [];
    let best = null;
    try {
        fs.writeFileSync(inPath, buffer);
        // Quality / fps / duration ladder: stop at the first encode
        // inside WhatsApp's animated-sticker target, otherwise keep
        // the smallest encode under the hard cap. Oversize stickers
        // are compressed, never skipped for size alone.
        const ladder = [
            { scale: 512, fps: 20, quality: 75, seconds: 4 },
            { scale: 512, fps: 15, quality: 55, seconds: 4 },
            { scale: 512, fps: 12, quality: 40, seconds: 3 },
            { scale: 448, fps: 10, quality: 28, seconds: 2.5 },
            { scale: 384, fps: 8, quality: 18, seconds: 2 },
            { scale: 320, fps: 6, quality: 10, seconds: 1.5 },
        ];
        for (let i = 0; i < ladder.length; i++) {
            const step = ladder[i];
            const outPath = path.join(os.tmpdir(), "tg-sticker-" + stamp + "-" + i + ".webp");
            outs.push(outPath);
            try {
                await runFfmpeg([
                    "-y", "-i", inPath, "-t", String(step.seconds),
                    "-vf", "fps=" + step.fps + ",scale=" + step.scale + ":" + step.scale + ":force_original_aspect_ratio=decrease,pad=" + step.scale + ":" + step.scale + ":(ow-iw)/2:(oh-ih)/2:color=black@0",
                    "-c:v", "libwebp", "-loop", "0", "-q:v", String(step.quality),
                    "-preset", "default", "-an", outPath,
                ]);
            } catch (e) { continue; }
            const out = fs.readFileSync(outPath);
            if (out.length <= ANIMATED_STICKER_CAP) return out;
            if (out.length <= STICKER_SEND_CAP && (!best || out.length < best.length)) best = out;
        }
        return best;
    } catch (e) {
        return best;
    } finally {
        try { fs.unlinkSync(inPath); } catch (e) {}
        for (const p of outs) try { fs.unlinkSync(p); } catch (e) {}
    }
}
function webmToAnimatedSticker(buffer) {
    return animatedToSticker(buffer, "webm");
}

// Static sticker (webp/png/other image) -> 512x512 WebP inside
// WhatsApp's ~100 KB static limit. Already-small webp passes
// through untouched (fast path); oversize images are resized and
// re-encoded at stepping quality instead of being skipped.
// Returns null only when the image cannot be decoded at all.
async function compressStaticSticker(buffer, mime) {
    if (!buffer || !buffer.length) return null;
    if (mime === "image/webp" && buffer.length <= STATIC_STICKER_CAP) return buffer;
    let sharp;
    try { sharp = require("sharp"); } catch (e) { return null; }
    try {
        const meta = await sharp(buffer).metadata();
        if ((meta.pages || 1) > 1) {
            // Animated webp: keep if it fits, else re-encode smaller.
            if (buffer.length <= ANIMATED_STICKER_CAP) return buffer;
            return await animatedToSticker(buffer, "webp");
        }
    } catch (e) { return null; }
    let best = null;
    for (const size of [512, 448, 384, 320]) {
        for (const quality of [85, 70, 55, 40, 28, 18, 10]) {
            try {
                const out = await sharp(buffer)
                    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
                    .webp({ quality, alphaQuality: Math.max(quality, 50), effort: 4 })
                    .toBuffer();
                if (out.length <= STATIC_STICKER_CAP) return out;
                if (!best || out.length < best.length) best = out;
            } catch (e) { return null; }
        }
        if (best && best.length <= STATIC_STICKER_CAP) break;
    }
    return best && best.length <= STICKER_SEND_CAP ? best : null;
}

// Telegram tgs (lottie) stickers -> animated WebP via
// utils/tgsConvert.js (Skia Skottie WASM + ffmpeg). Lazy-required
// and failure-proof: any problem returns null and the caller sends
// the honest note instead of crashing the relay.
async function tgsToAnimatedSticker(buffer) {
    try {
        const mod = require("./tgsConvert");
        if (!mod || typeof mod.tgsToAnimatedSticker !== "function") return null;
        const out = await mod.tgsToAnimatedSticker(buffer);
        return out && out.length && out.length <= STICKER_SEND_CAP ? out : null;
    } catch (e) {
        return null;
    }
}

function loadGram() {
    if (gramLoader) return gramLoader();
    // Lazy require: a deployment without the package must not crash.
    const { TelegramClient, Api } = require("telegram");
    const { StringSession } = require("telegram/sessions");
    const { NewMessage } = require("telegram/events");
    const { computeCheck } = require("telegram/Password");
    let Logger = null, LogLevel = null;
    try { ({ Logger, LogLevel } = require("telegram/extensions/Logger")); } catch (e) {}
    return { TelegramClient, Api, StringSession, NewMessage, computeCheck, Logger, LogLevel };
}

function safeErr(e) {
    // Telegram error codes only — never echo codes/passwords/session.
    return String((e && (e.errorMessage || e.message)) || "error").slice(0, 80);
}

function maskPhone(phone) {
    const d = String(phone || "").replace(/\D/g, "");
    return d.length > 4 ? "+" + d.slice(0, 2) + "•••" + d.slice(-2) : "your number";
}

// One bridge instance per Telegram account. cfg:
// { label, cmd, logTag, statePath, sessionPath, sessionEnv, chatEnv,
//   tokenEnv, tokenEnvAlt, modeEnv, autoConnectWithoutSession }
function createBridge(cfg) {
    const label = cfg.label;           // "Telegram" | "Telegram2" | "Telegram3"
    const cmd = cfg.cmd;               // ".t" | ".t2" | ".t3"
    const logTag = cfg.logTag;         // "[telegramBridge]" | "[telegramBridge2]" | "[telegramBridge3]"
    const STATE_PATH = cfg.statePath;
    const SESSION_PATH = cfg.sessionPath;

    let started = false;
    let polling = false;
    let offset = 0;
    let chatCache = null; // {id, title, type}
    let chatMode = null;  // mode the saved chat belongs to ("userbot"|"bot")
    let botInfo = null;   // {id, username} (bot mode, account 1 only)
    let lastSendAt = 0;
    let knownChats = new Map(); // id -> {id, title, type}
    let sendTimes = [];
    let relayTimes = [];
    let lastRelayAt = 0;
    let relayedIds = new Set(); // dedupe Telegram -> WA (this account)

    // ---- userbot state ----
    let tgClient = null;
    let tgMe = null;            // {id, username, firstName}
    let tgReady = false;
    let tgConnecting = null;
    let handlerRegistered = false;
    let loginFlow = null;       // {stage, phone, phoneCodeHash, tries, expiresAt}
    let loginCodeTimes = [];

    function token() {
        const main = String(process.env[cfg.tokenEnv] || "").trim();
        if (main) return main;
        return cfg.tokenEnvAlt ? String(process.env[cfg.tokenEnvAlt] || "").trim() : "";
    }
    // Own-account API credentials for this instance. Accounts 2/3
    // prefer their own suffixed pair and fall back to account 1's
    // pair only when neither suffixed value is set. One half set =
    // partial: never mix halves from two different API apps.
    function apiCreds() {
        const id = envApiId(cfg.apiIdEnv);
        const hash = envApiHash(cfg.apiHashEnv);
        if (id && hash) return { id, hash, state: "ok", source: cfg.apiIdEnv, idEnv: cfg.apiIdEnv, hashEnv: cfg.apiHashEnv };
        if (id || hash) return { id: 0, hash: "", state: "partial", idEnv: cfg.apiIdEnv, hashEnv: cfg.apiHashEnv };
        if (cfg.apiIdFallbackEnv && cfg.apiHashFallbackEnv) {
            const fid = envApiId(cfg.apiIdFallbackEnv);
            const fhash = envApiHash(cfg.apiHashFallbackEnv);
            if (fid && fhash) return { id: fid, hash: fhash, state: "ok", source: cfg.apiIdFallbackEnv, idEnv: cfg.apiIdFallbackEnv, hashEnv: cfg.apiHashFallbackEnv };
            if (fid || fhash) return { id: 0, hash: "", state: "partial", idEnv: cfg.apiIdFallbackEnv, hashEnv: cfg.apiHashFallbackEnv };
        }
        return { id: 0, hash: "", state: "none", idEnv: cfg.apiIdEnv, hashEnv: cfg.apiHashEnv };
    }
    function credsError() {
        const c = apiCreds();
        if (c.state === "partial") return label + " API credentials are incomplete: set BOTH " + c.idEnv + " and " + c.hashEnv + " on the deployment (only one is set now), then restart.";
        return "Own-account mode needs " + cfg.apiIdEnv + " + " + cfg.apiHashEnv + " set on the deployment first.";
    }
    function mode() {
        const explicit = String(process.env[cfg.modeEnv] || "").trim().toLowerCase();
        if (explicit === "bot") return token() ? "bot" : null;
        if (explicit === "userbot") return apiCreds().state === "ok" ? "userbot" : null;
        // Badge bot first: a BotFather token beats userbot env.
        if (token()) return "bot";
        if (apiCreds().state === "ok") return "userbot";
        return null;
    }
    function configured() { return Boolean(mode()); }

    // ---------------- shared state ----------------
    // A chosen userbot chat must keep its peer kind + access hash:
    // a bare numeric id is not enough for GramJS after a restart
    // (StringSession does not persist the entity cache), and a
    // basic group that migrated to a supergroup only accepts the
    // migrated channel peer — sending to the old chat id fails
    // with PEER_ID_INVALID. Old state files without these fields
    // still load; the peer is then re-resolved from dialogs.
    function normalizeChatEntry(c) {
        if (!c || c.id == null) return null;
        return {
            id: String(c.id),
            title: String(c.title || "chat"),
            type: String(c.type || ""),
            peerKind: ["user", "chat", "channel"].includes(c.peerKind) ? c.peerKind : "",
            accessHash: c.accessHash != null && String(c.accessHash) !== "" ? String(c.accessHash) : "",
            username: String(c.username || ""),
        };
    }
    function loadState() {
        try {
            const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
            if (s && s.chat && s.chat.id) {
                chatCache = normalizeChatEntry(s.chat);
                chatMode = s.chatMode || "bot"; // state files from before userbot mode
            }
            if (s && Number.isFinite(s.offset)) offset = s.offset;
            if (s && Array.isArray(s.knownChats)) for (const c of s.knownChats) {
                const entry = normalizeChatEntry(c);
                if (entry) knownChats.set(entry.id, entry);
            }
        } catch (e) {}
    }
    function saveState() {
        try {
            const data = { chat: chatCache, chatMode, offset, knownChats: [...knownChats.values()].slice(-50) };
            fs.writeFileSync(STATE_PATH + ".tmp", JSON.stringify(data));
            fs.renameSync(STATE_PATH + ".tmp", STATE_PATH);
        } catch (e) { console.error(logTag + " save state failed:", e.message); }
    }

    function chatTitle(chat) {
        return chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(" ") || chat.username || "chat";
    }
    function rememberChat(chat) {
        if (!chat || chat.id == null) return null;
        const prev = knownChats.get(String(chat.id));
        const entry = normalizeChatEntry({
            id: chat.id,
            title: chatTitle(chat),
            type: chat.type || (prev && prev.type) || "",
            peerKind: chat.peerKind || (prev && prev.peerKind) || "",
            accessHash: chat.accessHash != null && String(chat.accessHash) !== "" ? chat.accessHash : (prev && prev.accessHash) || "",
            username: chat.username || (prev && prev.username) || "",
        });
        knownChats.set(entry.id, entry);
        // Keep the chosen chat's peer details fresh too.
        if (chatCache && String(chatCache.id) === entry.id && entry.peerKind) chatCache = entry;
        return entry;
    }

    // Marked peer id (user +, basic chat -, channel -100...) for a
    // GramJS entity, plus the peer kind/access hash needed to send.
    function entityPeerInfo(entity) {
        if (!entity || entity.id == null) return null;
        const rawId = String(entity.id);
        const accessHash = entity.accessHash != null ? String(entity.accessHash) : "";
        const username = entity.username || "";
        // Basic group migrated to a supergroup: only the migrated
        // channel peer accepts messages now.
        if (entity.migratedTo && entity.migratedTo.channelId != null) {
            return {
                id: "-100" + String(entity.migratedTo.channelId),
                type: "group",
                peerKind: "channel",
                accessHash: entity.migratedTo.accessHash != null ? String(entity.migratedTo.accessHash) : accessHash,
                username,
            };
        }
        if (entity.className === "Channel" || entity.className === "ChannelForbidden") {
            return { id: "-100" + rawId.replace(/^-100/, ""), type: entity.megagroup ? "group" : "channel", peerKind: "channel", accessHash, username };
        }
        if (entity.className === "Chat" || entity.className === "ChatForbidden" || entity.className === "ChatEmpty") {
            return { id: "-" + rawId.replace(/^-/, ""), type: "group", peerKind: "chat", accessHash: "", username };
        }
        return { id: rawId.replace(/^-/, ""), type: "private", peerKind: "user", accessHash, username };
    }
    function dialogChatEntry(d) {
        const info = entityPeerInfo(d && d.entity);
        if (info) return { ...info, title: d.title || d.name || "chat" };
        return {
            id: String(d.id),
            title: d.title || d.name || "chat",
            type: d.isChannel ? "channel" : d.isGroup ? "group" : "private",
        };
    }

    // Chats available for "<cmd> chats / set". In userbot mode this
    // refreshes from the account's dialog list when logged in.
    async function listChats() {
        if (mode() === "userbot" && tgReady && tgClient) {
            try {
                const dialogs = await tgClient.getDialogs({ limit: 50 });
                for (const d of dialogs || []) {
                    if (!d || d.id == null) continue;
                    rememberChat(dialogChatEntry(d));
                }
                saveState();
            } catch (e) { console.error(logTag + " getDialogs failed:", e.message); }
        }
        return [...knownChats.values()].sort((a, b) => a.title.localeCompare(b.title));
    }

    // Owner choice by number (from "<cmd> chats") or raw chat id.
    async function setChat(selector) {
        const sel = String(selector || "").trim();
        if (!sel) throw new Error("Usage: " + cmd + " set <number or chat id>");
        let pick = null;
        const chats = await listChats();
        if (/^\d+$/.test(sel) && chats[Number(sel) - 1]) pick = chats[Number(sel) - 1];
        if (!pick && /^-?\d+$/.test(sel)) {
            const known = knownChats.get(sel);
            if (known) pick = known;
            else if (mode() === "userbot") {
                if (!tgReady) throw new Error(label + " account is not logged in yet. Use " + cmd + " login <phone> in private chat first.");
                const entity = await tgClient.getEntity(sel).catch(() => null);
                if (entity) {
                    const info = entityPeerInfo(entity) || { id: sel, type: "private", peerKind: "", accessHash: "", username: "" };
                    pick = rememberChat({
                        ...info,
                        title: entity.title || [entity.firstName, entity.lastName].filter(Boolean).join(" ") || entity.username || "chat",
                    });
                }
            } else {
                const chat = await api("getChat", { chat_id: sel }).catch(() => null);
                if (chat) pick = rememberChat(chat);
            }
        }
        if (!pick) throw new Error("Chat not found: " + sel + ". Use " + cmd + " chats to see the list first.");
        chatCache = pick;
        chatMode = mode();
        saveState();
        console.log(logTag + " chat set to " + pick.title + " (" + pick.type + ")");
        return chatCache;
    }

    async function discoverChat() {
        const m = mode();
        if (chatCache && chatMode === m) return chatCache;
        const envId = String(process.env[cfg.chatEnv] || "").trim();
        if (envId) {
            const known = knownChats.get(envId);
            if (known) { chatCache = known; chatMode = m; return chatCache; }
            if (m === "bot") {
                const chat = await api("getChat", { chat_id: envId }).catch(() => null);
                chatCache = chat ? rememberChat(chat) : { id: envId, title: "chat", type: "" };
            } else {
                chatCache = { id: envId, title: "chat", type: "" };
            }
            chatMode = m;
            saveState();
            return chatCache;
        }
        return null;
    }

    async function paceSend() {
        if (!withinCap(sendTimes, SEND_CAP_PER_HOUR)) {
            throw new Error(label + " send limit reached for this hour (ban protection). Try again later.");
        }
        const wait = Math.max(0, SEND_GAP_MS - (Date.now() - lastSendAt));
        if (wait) await new Promise((r) => setTimeout(r, wait));
        lastSendAt = Date.now();
        sendTimes.push(lastSendAt);
    }

    // Build a GramJS InputPeer from the saved peer kind + access
    // hash. Returns null for old saved chats without peer details.
    function savedInputPeer(chat) {
        if (!chat || !chat.peerKind || !tgClient || !tgClient._gram) return null;
        const Api = tgClient._gram.Api;
        const id = String(chat.id);
        try {
            if (chat.peerKind === "chat") return new Api.InputPeerChat({ chatId: BigInt(id.replace(/^-/, "")) });
            if (!chat.accessHash) return null;
            if (chat.peerKind === "channel") return new Api.InputPeerChannel({ channelId: BigInt(id.replace(/^-100/, "")), accessHash: BigInt(chat.accessHash) });
            if (chat.peerKind === "user") return new Api.InputPeerUser({ userId: BigInt(id.replace(/^-/, "")), accessHash: BigInt(chat.accessHash) });
        } catch (e) { return null; }
        return null;
    }

    // Re-resolve the chosen chat from a fresh dialog list (this
    // also refreshes GramJS's entity cache and our saved access
    // hash, and follows basic-group -> supergroup migration).
    // Falls back to getEntity. Returns an InputPeer/entity or null.
    async function refreshInputPeer(chat) {
        if (!tgClient) return null;
        try {
            const dialogs = await tgClient.getDialogs({ limit: 100 });
            for (const d of dialogs || []) {
                if (!d || d.id == null) continue;
                const entry = rememberChat(dialogChatEntry(d));
                if (entry.id === String(chat.id) || String(d.id) === String(chat.id)) {
                    if (chatCache && String(chatCache.id) === String(chat.id)) { chatCache = entry; saveState(); }
                    return d.inputEntity || d.entity || savedInputPeer(entry);
                }
            }
        } catch (e) { console.error(logTag + " getDialogs refresh failed:", e.message); }
        try {
            const entity = await tgClient.getEntity(chat.username ? "@" + chat.username : String(chat.id));
            if (entity) {
                const info = entityPeerInfo(entity);
                if (info) {
                    const entry = rememberChat({ ...info, title: chat.title });
                    if (chatCache && String(chatCache.id) === String(chat.id)) { chatCache = entry; saveState(); }
                }
                return entity;
            }
        } catch (e) { /* fall through to honest error */ }
        return null;
    }

    async function sendUserbotMessage(chat, body) {
        let peer = savedInputPeer(chat);
        if (!peer) peer = await refreshInputPeer(chat);
        if (!peer) peer = String(chat.id); // last resort: GramJS cache
        try {
            return await tgClient.sendMessage(peer, { message: body });
        } catch (e) {
            if (!safeErr(e).includes("PEER_ID_INVALID")) throw e;
            console.error(logTag + " send peer invalid (" + (chat.type || "chat") + "/" + (chat.peerKind || "unknown") + "), refreshing entity and retrying once");
            const fresh = await refreshInputPeer(chatCache && String(chatCache.id) === String(chat.id) ? chatCache : chat);
            if (!fresh || fresh === peer) {
                throw new Error("Telegram could not send to " + chat.title + " (PEER_ID_INVALID). Run " + cmd + " chats, then " + cmd + " set <number> again, then retry.");
            }
            try {
                return await tgClient.sendMessage(fresh, { message: body });
            } catch (e2) {
                if (safeErr(e2).includes("PEER_ID_INVALID")) {
                    throw new Error("Telegram could not send to " + chat.title + " (PEER_ID_INVALID). Run " + cmd + " chats, then " + cmd + " set <number> again, then retry.");
                }
                throw e2;
            }
        }
    }

    async function sendToTelegram(text) {
        const m = mode();
        if (!m) throw new Error(label + " is not configured on the deployment. Set " + cfg.tokenEnv + " (BotFather bot token) or " + cfg.apiIdEnv + " + " + cfg.apiHashEnv + " (own account).");
        const chat = await discoverChat();
        if (!chat) throw new Error(m === "userbot"
            ? "No " + label + " chat chosen yet. Use " + cmd + " chats, then " + cmd + " set <number>."
            : "No " + label + " chat chosen yet. Add the bot to a Telegram group, send a message there, then use " + cmd + " chats and " + cmd + " set <number>.");
        await paceSend();
        const body = String(text).slice(0, 4000);
        // Echo guard: another own account in the same chat sees this
        // post as incoming (channel posts carry the channel as
        // sender) and would relay it back to WhatsApp.
        const echoKey = bridgeEcho.registerEcho("text", body);
        if (m === "userbot") {
            if (!tgReady || !tgClient) throw new Error(label + " account is not logged in yet. Use " + cmd + " login <phone> in private chat first.");
            let out;
            try { out = await sendUserbotMessage(chat, body); }
            catch (e) { bridgeEcho.unregisterEcho(echoKey); throw e; }
            const effChat = chatCache && chatMode === "userbot" ? chatCache : chat;
            if (out && out.id != null) {
                sharedSentIds.add(effChat.id + ":" + out.id);
                sharedSentIds = trimSet(sharedSentIds, 400);
            }
            return { chat: effChat, messageId: out && out.id };
        }
        let out;
        try { out = await api("sendMessage", { chat_id: chat.id, text: body }); }
        catch (e) { bridgeEcho.unregisterEcho(echoKey); throw e; }
        if (out && out.message_id != null) {
            sharedSentIds.add(chat.id + ":" + out.message_id);
            sharedSentIds = trimSet(sharedSentIds, 400);
        }
        return { chat, messageId: out && out.message_id };
    }

    function relayLabel(chatTitleText, name) {
        return "✈️ " + label + " [" + chatTitleText + "] " + name;
    }
    // Relay cap + pacing gate. Media relays wait for the gap so a
    // burst of stickers/photos cannot flood the WhatsApp group.
    async function relayGate(pace) {
        if (!sockRef || !MAIN_GROUP_JID()) return false;
        if (!withinCap(relayTimes, RELAY_CAP_PER_HOUR)) return false;
        if (pace) {
            const wait = Math.max(0, RELAY_GAP_MS - (Date.now() - lastRelayAt));
            if (wait) await new Promise((r) => setTimeout(r, wait));
            if (!withinCap(relayTimes, RELAY_CAP_PER_HOUR)) return false;
        }
        lastRelayAt = Date.now();
        relayTimes.push(lastRelayAt);
        return true;
    }
    async function relayTextToWhatsApp(chatTitleText, name, content) {
        if (!(await relayGate(false))) return false;
        await sockRef.sendMessage(MAIN_GROUP_JID(), { text: relayLabel(chatTitleText, name) + ": " + content.slice(0, 1500) });
        console.log(logTag + " " + label + " -> WA relayed (" + content.length + " chars)");
        return true;
    }

    // Send one downloaded media buffer to the WhatsApp group with
    // the relay label. Stickers/voice/audio cannot carry a caption
    // on WhatsApp, so the label goes as a short text first (same
    // pattern as anti-delete). Never throws for a single bad file:
    // failures become an honest English note instead of a crash.
    async function relayMediaToWhatsApp(chatTitleText, name, media, buffer, caption) {
        const head = relayLabel(chatTitleText, name);
        const cap = caption ? head + ": " + caption.slice(0, 900) : head;
        if (!(await relayGate(true))) return false;
        try {
            if (media.kind === "sticker") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { text: cap });
                await sockRef.sendMessage(MAIN_GROUP_JID(), { sticker: buffer });
            } else if (media.kind === "sticker-animated") {
                const webp = await webmToAnimatedSticker(buffer);
                await sockRef.sendMessage(MAIN_GROUP_JID(), { text: cap });
                if (webp) await sockRef.sendMessage(MAIN_GROUP_JID(), { sticker: webp });
                else await sockRef.sendMessage(MAIN_GROUP_JID(), { video: buffer, gifPlayback: true });
            } else if (media.kind === "sticker-tgs") {
                const webp = await tgsToAnimatedSticker(buffer);
                if (webp) {
                    await sockRef.sendMessage(MAIN_GROUP_JID(), { text: cap });
                    await sockRef.sendMessage(MAIN_GROUP_JID(), { sticker: webp });
                } else {
                    // Conversion failed — honest note fallback.
                    await sockRef.sendMessage(MAIN_GROUP_JID(), {
                        text: head + ": sent an animated sticker (Telegram lottie stickers cannot be shown on WhatsApp)." +
                            (caption ? " \u2014 " + caption.slice(0, 900) : ""),
                    });
                }
            } else if (media.kind === "photo") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { image: buffer, caption: cap });
            } else if (media.kind === "video") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { video: buffer, caption: cap });
            } else if (media.kind === "gif") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { video: buffer, gifPlayback: true, caption: cap });
            } else if (media.kind === "voice") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { text: cap });
                await sockRef.sendMessage(MAIN_GROUP_JID(), { audio: buffer, ptt: true, mimetype: media.mime || "audio/ogg; codecs=opus" });
            } else if (media.kind === "audio") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { text: cap });
                await sockRef.sendMessage(MAIN_GROUP_JID(), { audio: buffer, mimetype: media.mime || "audio/mpeg" });
            } else {
                await sockRef.sendMessage(MAIN_GROUP_JID(), {
                    document: buffer,
                    fileName: media.fileName || "file",
                    mimetype: media.mime || "application/octet-stream",
                    caption: cap,
                });
            }
            console.log(logTag + " " + label + " -> WA relayed " + media.kind + " (" + buffer.length + " bytes)");
            return true;
        } catch (e) {
            console.error(logTag + " media relay send failed (" + media.kind + "):", e.message);
            try {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { text: head + ": sent a " + media.kind.replace("sticker-animated", "sticker").replace("sticker-tgs", "sticker") + " that could not be relayed to WhatsApp." });
            } catch (e2) {}
            return false;
        }
    }

    // Honest note for media we cannot or will not download
    // (too large, location/poll/etc).
    async function relayNoteToWhatsApp(chatTitleText, name, note, caption) {
        const text = relayLabel(chatTitleText, name) + ": " + note + (caption ? " — " + caption.slice(0, 900) : "");
        if (!(await relayGate(true))) return false;
        await sockRef.sendMessage(MAIN_GROUP_JID(), { text });
        console.log(logTag + " " + label + " -> WA relayed note");
        return true;
    }

    // Links must survive the relay whole: hidden text-url
    // entities carry the real URL outside the visible text, and
    // link-preview (webpage) media carries it outside the text
    // too. Append any link not already present in the text.
    function appendLinks(content, links) {
        const missing = [...new Set((links || []).filter(Boolean).map((u) => String(u).trim()))]
            .filter((u) => u && !content.includes(u));
        if (!missing.length) return content;
        return (content ? content + "\n" : "") + missing.join("\n");
    }
    function userLinks(message, content) {
        const links = [];
        for (const e of message.entities || []) {
            if (!e) continue;
            if (e.className === "MessageEntityTextUrl" && e.url) links.push(e.url);
            else if (e.className === "MessageEntityUrl" && Number.isFinite(e.offset) && Number.isFinite(e.length)) {
                links.push(content.slice(e.offset, e.offset + e.length));
            }
        }
        const media = message.media;
        if (media && media.className === "MessageMediaWebPage" && media.webpage) {
            const page = media.webpage;
            if (page.url) links.push(page.url);
            else if (page.displayUrl) links.push(/^https?:\/\//i.test(page.displayUrl) ? page.displayUrl : "https://" + page.displayUrl);
        }
        return links;
    }
    function botLinks(message, content) {
        const links = [];
        for (const e of [...(message.entities || []), ...(message.caption_entities || [])]) {
            if (!e) continue;
            if (e.type === "text_link" && e.url) links.push(e.url);
            else if (e.type === "url" && Number.isFinite(e.offset) && Number.isFinite(e.length)) {
                links.push(content.slice(e.offset, e.offset + e.length));
            }
        }
        if (message.link_preview_options && message.link_preview_options.url) links.push(message.link_preview_options.url);
        return links;
    }

    function mediaCapFor(kind) {
        return kind.startsWith("sticker") ? STICKER_DOWNLOAD_CAP : MEDIA_CAP_BYTES;
    }
    function tooLargeNote(media) {
        const mb = media.size ? " (" + Math.round(media.size / 1024 / 1024) + " MB)" : "";
        const what = media.kind.startsWith("sticker") ? "sticker" : media.kind;
        return "sent a " + what + mb + " — too large to relay (16 MB limit).";
    }

    // ---------------- BotFather bot mode (any account) ----------------
    async function api(method, body) {
        let res;
        try {
            res = await fetch("https://api.telegram.org/bot" + token() + "/" + method, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body || {}),
                signal: AbortSignal.timeout(method === "getUpdates" ? 40000 : 15000),
            });
        } catch (e) {
            throw new Error("Telegram network error (" + method + ")");
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
            const err = new Error("Telegram HTTP " + res.status + (data.description ? ": " + data.description : ""));
            err.status = res.status;
            throw err;
        }
        return data.result;
    }

    // Badge-bot mode media: Bot API message fields -> relay kind.
    function botMediaInfo(message) {
        if (message.sticker) {
            const s = message.sticker;
            const kind = s.is_video ? "sticker-animated" : s.is_animated ? "sticker-tgs" : "sticker";
            return { kind, fileId: s.file_id, size: Number(s.file_size || 0), mime: s.is_video ? "video/webm" : s.is_animated ? "application/x-tgsticker" : "image/webp" };
        }
        if (Array.isArray(message.photo) && message.photo.length) {
            const p = message.photo[message.photo.length - 1];
            return { kind: "photo", fileId: p.file_id, size: Number(p.file_size || 0), mime: "image/jpeg" };
        }
        if (message.animation) return { kind: "gif", fileId: message.animation.file_id, size: Number(message.animation.file_size || 0), mime: message.animation.mime_type || "video/mp4" };
        if (message.video) return { kind: "video", fileId: message.video.file_id, size: Number(message.video.file_size || 0), mime: message.video.mime_type || "video/mp4" };
        if (message.video_note) return { kind: "video", fileId: message.video_note.file_id, size: Number(message.video_note.file_size || 0), mime: "video/mp4" };
        if (message.voice) return { kind: "voice", fileId: message.voice.file_id, size: Number(message.voice.file_size || 0), mime: message.voice.mime_type || "audio/ogg; codecs=opus" };
        if (message.audio) return { kind: "audio", fileId: message.audio.file_id, size: Number(message.audio.file_size || 0), mime: message.audio.mime_type || "audio/mpeg", fileName: message.audio.file_name || "" };
        if (message.document) return { kind: "document", fileId: message.document.file_id, size: Number(message.document.file_size || 0), mime: message.document.mime_type || "application/octet-stream", fileName: message.document.file_name || "file" };
        if (message.location) return { kind: "other", note: "sent a location (not relayed)." };
        if (message.contact) return { kind: "other", note: "sent a contact (not relayed)." };
        if (message.poll) return { kind: "other", note: "sent a poll (not relayed)." };
        return null;
    }

    async function downloadBotFile(fileId) {
        const file = await api("getFile", { file_id: fileId });
        if (!file || !file.file_path) throw new Error("Telegram file path missing");
        // The token is in this URL — never log it.
        const res = await fetch("https://api.telegram.org/file/bot" + token() + "/" + file.file_path, {
            signal: AbortSignal.timeout(MEDIA_DOWNLOAD_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error("Telegram file download HTTP " + res.status);
        return Buffer.from(await res.arrayBuffer());
    }

    async function relayToWhatsApp(message) {
        if (!sockRef || !message || !message.chat) return;
        const entry = rememberChat(message.chat);
        if (!chatCache || chatMode !== "bot") { chatCache = entry; chatMode = "bot"; saveState(); console.log(logTag + " chat auto-set to " + entry.title); }
        if (String(message.chat.id) !== String(chatCache.id)) { saveState(); return; }
        if (message.from && (message.from.is_bot || (botInfo && String(message.from.id) === String(botInfo.id)))) return;
        // A message any bridge account sent (badge or own account),
        // or sent by one of the own accounts, never relays back.
        if (message.message_id != null && sharedSentIds.has(message.chat.id + ":" + message.message_id)) return;
        if (message.from && ownAccountIds.has(String(message.from.id))) return;
        let content = String(message.text || message.caption || "").trim();
        const rawContent = content;
        const links = botLinks(message, content);
        content = appendLinks(await maybeTranslateText(content), links);
        const media = botMediaInfo(message);
        if (!content && !media) return;
        if (bridgeEcho.consumeEcho(media ? media.kind : "text", rawContent) || (media && bridgeEcho.consumeEcho("audio", rawContent))) return;
        const dedupeKey = "bot:" + message.chat.id + ":" + message.message_id;
        if (relayedIds.has(dedupeKey)) return;
        // Several accounts in the same chat see the same message —
        // relay it to WhatsApp only once. Same key shape as the
        // userbot path, so badge + own-account mixes dedupe too.
        const sharedKey = message.chat.id + ":" + message.message_id;
        if (sharedRelayedKeys.has(sharedKey)) return;
        relayedIds.add(dedupeKey);
        relayedIds = trimSet(relayedIds, 200);
        sharedRelayedKeys.add(sharedKey);
        sharedRelayedKeys = trimSet(sharedRelayedKeys, 400);
        const name = (message.from && ([message.from.first_name, message.from.last_name].filter(Boolean).join(" ") || message.from.username)) || "Telegram";
        if (!media) { await relayTextToWhatsApp(chatCache.title, name, content); return; }
        if (media.kind === "other") { await relayNoteToWhatsApp(chatCache.title, name, media.note, content); return; }
        if (media.size && media.size > mediaCapFor(media.kind)) {
            await relayNoteToWhatsApp(chatCache.title, name, tooLargeNote(media), content);
            return;
        }
        if (!withinCap(relayTimes, RELAY_CAP_PER_HOUR)) return;
        let buffer;
        try {
            buffer = await downloadBotFile(media.fileId);
        } catch (e) {
            console.error(logTag + " media download failed (" + media.kind + "):", e.message);
            await relayNoteToWhatsApp(chatCache.title, name, "sent a " + media.kind.replace("sticker-animated", "sticker").replace("sticker-tgs", "sticker") + " that could not be downloaded from Telegram.", content);
            return;
        }
        if (!buffer || !buffer.length || buffer.length > mediaCapFor(media.kind)) {
            await relayNoteToWhatsApp(chatCache.title, name, tooLargeNote({ ...media, size: buffer ? buffer.length : media.size }), content);
            return;
        }
        await relayMediaToWhatsApp(chatCache.title, name, media, buffer, content);
    }

    async function pollLoop() {
        if (polling) return;
        polling = true;
        let failures = 0;
        while (mode() === "bot") {
            try {
                const updates = await api("getUpdates", { offset, timeout: 30, allowed_updates: ["message"] });
                failures = 0;
                for (const u of updates || []) {
                    if (u.update_id >= offset) offset = u.update_id + 1;
                    if (u.message) await relayToWhatsApp(u.message).catch((e) => console.error(logTag + " relay failed:", e.message));
                }
                if ((updates || []).length) saveState();
            } catch (e) {
                if (e.status === 401 || e.status === 404) {
                    console.error(logTag + " token rejected (HTTP " + e.status + ") — polling stopped. Check " + cfg.tokenEnv + ".");
                    break;
                }
                if (e.status === 409) {
                    console.error(logTag + " another instance is polling this bot (HTTP 409) — retrying slowly.");
                }
                failures++;
                const delay = Math.min(60000, 5000 * failures);
                await new Promise((r) => setTimeout(r, delay));
            }
        }
        polling = false;
    }

    // ---------------- own-account userbot mode (GramJS) ----------------
    function readSession() {
        const envSession = String(process.env[cfg.sessionEnv] || "").trim();
        if (envSession) return envSession;
        try { return fs.readFileSync(SESSION_PATH, "utf8").trim(); } catch (e) { return ""; }
    }
    function saveSession(sessionString) {
        if (!sessionString) return;
        try {
            fs.writeFileSync(SESSION_PATH, sessionString, { mode: 0o600 });
            try { fs.chmodSync(SESSION_PATH, 0o600); } catch (e) {}
        } catch (e) { console.error(logTag + " save session failed:", e.message); }
    }

    function ensureClient() {
        if (tgClient) return tgClient;
        let gram;
        try {
            gram = loadGram();
        } catch (e) {
            const err = new Error("The telegram package is not installed on this deployment yet, so the own-account bridge cannot start. The bot needs a redeploy with the updated package.json (autoupdate does not install new packages).");
            err.code = "GRAMJS_MISSING";
            throw err;
        }
        const opts = {
            connectionRetries: 5,
            retryDelay: 2000,
            autoReconnect: true,
            deviceModel: "Hope Bot",
            systemVersion: "Hope Bot bridge",
            appVersion: "1.0.10",
        };
        if (gram.Logger && gram.LogLevel) opts.baseLogger = new gram.Logger(gram.LogLevel.ERROR);
        const creds = apiCreds();
        tgClient = new gram.TelegramClient(new gram.StringSession(readSession()), creds.id, creds.hash, opts);
        tgClient._gram = gram;
        return tgClient;
    }

    function noteMe(me) {
        tgMe = { id: String(me.id), username: me.username || "", firstName: me.firstName || "" };
        ownAccountIds.add(tgMe.id);
    }

    async function connectUserbot() {
        const client = ensureClient();
        if (tgReady) return client;
        if (tgConnecting) return tgConnecting;
        tgConnecting = (async () => {
            await client.connect();
            const me = await client.getMe().catch(() => null);
            if (me) {
                noteMe(me);
                tgReady = true;
                registerHandler(client);
                console.log(logTag + " userbot ready" + (tgMe.username ? " as @" + tgMe.username : ""));
            } else {
                console.log(logTag + " userbot env set, no session yet — waiting for " + cmd + " login in private chat.");
            }
            return client;
        })();
        try { return await tgConnecting; } finally { tgConnecting = null; }
    }

    function registerHandler(client) {
        if (handlerRegistered) return;
        const gram = client._gram;
        client.addEventHandler((event) => {
            relayUserMessage(event && event.message).catch((e) => console.error(logTag + " relay failed:", e.message));
        }, new gram.NewMessage({ incoming: true }));
        handlerRegistered = true;
    }

    // Own-account mode media: GramJS message -> relay kind.
    // message.media is the raw MTProto media; the getters
    // (photo/document/sticker/video/voice/audio/gif) are shortcuts.
    function userMediaInfo(message) {
        const media = message && message.media;
        if (!media) return null;
        const cls = media.className || "";
        if (cls === "MessageMediaGeo" || cls === "MessageMediaGeoLive" || cls === "MessageMediaVenue") return { kind: "other", note: "sent a location (not relayed)." };
        if (cls === "MessageMediaContact") return { kind: "other", note: "sent a contact (not relayed)." };
        if (cls === "MessageMediaPoll") return { kind: "other", note: "sent a poll (not relayed)." };
        const photo = message.photo || (cls === "MessageMediaPhoto" ? media.photo : null);
        if (photo) {
            let size = 0;
            try {
                const sizes = photo.sizes || [];
                const last = sizes[sizes.length - 1];
                size = Number((last && (last.size || (last.sizes && last.sizes[last.sizes.length - 1]))) || 0);
            } catch (e) {}
            return { kind: "photo", size, mime: "image/jpeg" };
        }
        const doc = message.document || media.document;
        if (!doc) return null;
        const mime = String(doc.mimeType || "");
        const size = Number(doc.size || 0);
        const attrs = Array.isArray(doc.attributes) ? doc.attributes : [];
        const attr = (name) => attrs.find((a) => a && a.className === name);
        const fileAttr = attr("DocumentAttributeFilename");
        const fileName = (fileAttr && fileAttr.fileName) || "";
        if (attr("DocumentAttributeSticker") || message.sticker) {
            if (mime === "video/webm") return { kind: "sticker-animated", size, mime };
            if (mime === "application/x-tgsticker" || /\.tgs$/i.test(fileName)) return { kind: "sticker-tgs", size, mime };
            return { kind: "sticker", size, mime: mime || "image/webp" };
        }
        if (attr("DocumentAttributeAnimated") || message.gif) return { kind: "gif", size, mime: mime || "video/mp4" };
        const videoAttr = attr("DocumentAttributeVideo");
        if (videoAttr || message.video || message.videoNote || mime.startsWith("video/")) {
            return { kind: "video", size, mime: mime || "video/mp4" };
        }
        const audioAttr = attr("DocumentAttributeAudio");
        if ((audioAttr && audioAttr.voice) || message.voice) {
            return { kind: "voice", size, mime: mime || "audio/ogg; codecs=opus" };
        }
        if (audioAttr || message.audio || mime.startsWith("audio/")) {
            return { kind: "audio", size, mime: mime || "audio/mpeg", fileName };
        }
        if (mime.startsWith("image/")) return { kind: "photo", size, mime };
        return { kind: "document", size, mime: mime || "application/octet-stream", fileName: fileName || "file" };
    }

    // Telegram (own account) -> WhatsApp. Loop guards: outgoing
    // messages, messages any bridge account itself sent, messages
    // sent by any own account or badge bot, other chats, duplicates
    // (including the same message already relayed by another
    // account when several accounts sit in the same chat).
    async function relayUserMessage(message) {
        if (!sockRef || !message) return;
        if (message.out) return;
        const chatId = message.chatId != null ? String(message.chatId) : "";
        if (!chatId || !chatCache || chatMode !== "userbot") return;
        if (chatId !== String(chatCache.id)) return;
        if (message.id != null && sharedSentIds.has(chatId + ":" + message.id)) return;
        if (message.senderId != null && ownAccountIds.has(String(message.senderId))) return;
        if (message.senderId != null && sharedBotIds.has(String(message.senderId))) return;
        let content = String(message.message || message.text || "").trim();
        const rawContent = content;
        const links = userLinks(message, content);
        content = appendLinks(await maybeTranslateText(content), links);
        const media = userMediaInfo(message);
        if (!content && !media) return;
        // Own bridge send echo (e.g. .song audio posted by another
        // own account into this channel) — never relay it back.
        if (bridgeEcho.consumeEcho(media ? media.kind : "text", rawContent) || (media && bridgeEcho.consumeEcho("audio", rawContent))) return;
        const sharedKey = chatId + ":" + message.id;
        if (message.id != null && sharedRelayedKeys.has(sharedKey)) return;
        const dedupeKey = "user:" + chatId + ":" + message.id;
        if (relayedIds.has(dedupeKey)) return;
        relayedIds.add(dedupeKey);
        relayedIds = trimSet(relayedIds, 200);
        if (message.id != null) {
            sharedRelayedKeys.add(sharedKey);
            sharedRelayedKeys = trimSet(sharedRelayedKeys, 400);
        }
        let name = "Telegram";
        try {
            const sender = typeof message.getSender === "function" ? await message.getSender() : null;
            if (sender) name = [sender.firstName, sender.lastName].filter(Boolean).join(" ") || sender.username || sender.title || name;
        } catch (e) {}
        if (!media) { await relayTextToWhatsApp(chatCache.title, name, content); return; }
        if (media.kind === "other") { await relayNoteToWhatsApp(chatCache.title, name, media.note, content); return; }
        if (media.size && media.size > mediaCapFor(media.kind)) {
            await relayNoteToWhatsApp(chatCache.title, name, tooLargeNote(media), content);
            return;
        }
        if (!withinCap(relayTimes, RELAY_CAP_PER_HOUR)) return;
        if (!tgClient || typeof tgClient.downloadMedia !== "function") {
            await relayNoteToWhatsApp(chatCache.title, name, "sent a " + media.kind.replace("sticker-animated", "sticker").replace("sticker-tgs", "sticker") + " that could not be downloaded from Telegram.", content);
            return;
        }
        let buffer;
        try {
            buffer = await Promise.race([
                tgClient.downloadMedia(message, {}),
                new Promise((_, rej) => setTimeout(() => rej(new Error("download timed out")), MEDIA_DOWNLOAD_TIMEOUT_MS)),
            ]);
        } catch (e) {
            console.error(logTag + " media download failed (" + media.kind + "):", safeErr(e));
            await relayNoteToWhatsApp(chatCache.title, name, "sent a " + media.kind.replace("sticker-animated", "sticker").replace("sticker-tgs", "sticker") + " that could not be downloaded from Telegram.", content);
            return;
        }
        if (buffer && !Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
        if (!buffer || !buffer.length || buffer.length > mediaCapFor(media.kind)) {
            await relayNoteToWhatsApp(chatCache.title, name, tooLargeNote({ ...media, size: buffer ? buffer.length : media.size }), content);
            return;
        }
        await relayMediaToWhatsApp(chatCache.title, name, media, buffer, content);
    }

    function loginFlowAlive() {
        if (loginFlow && Date.now() > loginFlow.expiresAt) loginFlow = null;
        return loginFlow;
    }

    // Step 1: "<cmd> login <phone>" — request the login code.
    async function startLogin(phoneRaw) {
        if (mode() !== "userbot") throw new Error(credsError());
        const phone = String(phoneRaw || "").replace(/[\s()-]/g, "");
        if (!/^\+\d{7,15}$/.test(phone)) throw new Error("Usage: " + cmd + " login +<country code><number> (example format: +39xxxxxxxxx)");
        if (!withinCap(loginCodeTimes, LOGIN_CODE_CAP_PER_HOUR)) {
            throw new Error("Too many login code requests this hour (ban protection). Wait a while, then try " + cmd + " login again.");
        }
        const client = ensureClient();
        await client.connect();
        loginCodeTimes.push(Date.now());
        let result;
        try {
            const creds = apiCreds();
            result = await client.sendCode({ apiId: creds.id, apiHash: creds.hash }, phone);
        } catch (e) {
            throw new Error("Telegram refused the code request (" + safeErr(e) + "). Check the number and try again later.");
        }
        loginFlow = { stage: "code", phone, phoneCodeHash: result.phoneCodeHash, tries: 0, expiresAt: Date.now() + LOGIN_FLOW_TTL_MS };
        return { phoneMasked: maskPhone(phone), viaApp: Boolean(result.isCodeViaApp) };
    }

    async function finishLogin(client) {
        loginFlow = null;
        try { saveSession(client.session.save()); } catch (e) {}
        const me = await client.getMe().catch(() => null);
        if (me) noteMe(me);
        tgReady = true;
        registerHandler(client);
        console.log(logTag + " userbot logged in" + (tgMe && tgMe.username ? " as @" + tgMe.username : ""));
        return tgMe;
    }

    // Step 2: "<cmd> code <code>"
    async function submitCode(codeRaw) {
        const flow = loginFlowAlive();
        if (!flow || flow.stage !== "code") throw new Error("No login in progress. Start with " + cmd + " login +<number> in private chat.");
        const code = String(codeRaw || "").replace(/\D/g, "");
        if (!code) throw new Error("Usage: " + cmd + " code <the code Telegram sent you>");
        if (++flow.tries > LOGIN_TRIES_CAP) { loginFlow = null; throw new Error("Too many wrong tries. Start again with " + cmd + " login +<number>."); }
        const client = ensureClient();
        const gram = client._gram;
        try {
            await client.invoke(new gram.Api.auth.SignIn({ phoneNumber: flow.phone, phoneCodeHash: flow.phoneCodeHash, phoneCode: code }));
        } catch (e) {
            if (safeErr(e).includes("SESSION_PASSWORD_NEEDED")) {
                flow.stage = "password";
                flow.tries = 0;
                flow.expiresAt = Date.now() + LOGIN_FLOW_TTL_MS;
                return { needPassword: true };
            }
            throw new Error("Login code not accepted (" + safeErr(e) + "). Check the code and send " + cmd + " code <code> again.");
        }
        const me = await finishLogin(client);
        return { needPassword: false, me };
    }

    // Step 3 (only with 2FA): "<cmd> password <password>"
    async function submitPassword(passwordRaw) {
        const flow = loginFlowAlive();
        if (!flow || flow.stage !== "password") throw new Error("No password step in progress. Start with " + cmd + " login +<number> in private chat.");
        const password = String(passwordRaw || "");
        if (!password) throw new Error("Usage: " + cmd + " password <your Telegram 2FA password>");
        if (++flow.tries > LOGIN_TRIES_CAP) { loginFlow = null; throw new Error("Too many wrong tries. Start again with " + cmd + " login +<number>."); }
        const client = ensureClient();
        const gram = client._gram;
        try {
            const pwd = await client.invoke(new gram.Api.account.GetPassword());
            const check = await gram.computeCheck(pwd, password);
            await client.invoke(new gram.Api.auth.CheckPassword({ password: check }));
        } catch (e) {
            throw new Error("Password not accepted (" + safeErr(e) + "). Send " + cmd + " password <password> again.");
        }
        const me = await finishLogin(client);
        return { me };
    }

    async function logoutUserbot() {
        const client = tgClient;
        loginFlow = null;
        tgReady = false;
        if (tgMe) ownAccountIds.delete(tgMe.id);
        tgMe = null;
        handlerRegistered = false;
        if (client) {
            try { await client.invoke(new client._gram.Api.auth.LogOut()); } catch (e) {}
            try { await client.disconnect(); } catch (e) {}
        }
        tgClient = null;
        try { fs.unlinkSync(SESSION_PATH); } catch (e) {}
        console.log(logTag + " userbot logged out, local session removed");
    }

    // Download a whole sticker pack by short name (t.me/addstickers/<name>)
    // through this logged-in own account. Every sticker in the pack
    // is fetched — no preview cap and no total-size cap. Downloads
    // and conversions run with bounded concurrency; oversize
    // stickers are compressed into WhatsApp's sticker limits
    // (static ~100 KB, animated ~500 KB) instead of being skipped.
    // A sticker is only counted failed when its download or
    // conversion truly fails. Optional opts.onPack({title,total})
    // fires once the pack is known and opts.onSticker(sticker,
    // index) fires in pack order as stickers become ready, so the
    // caller can start sending while the rest still download.
    let packDownloadTimes = [];
    async function fetchStickerPack(shortName, opts) {
        const o = opts || {};
        if (mode() !== "userbot") throw new Error(label + " is not in own-account mode, so sticker packs cannot be downloaded. Log in with " + cmd + " login in private chat first.");
        if (!withinCap(packDownloadTimes, 5)) throw new Error("Too many sticker pack downloads this hour (ban protection). Try again later.");
        const client = await connectUserbot();
        if (!tgReady) throw new Error(label + " account is not logged in yet. Use " + cmd + " login +<number> in private chat first.");
        const Api = client._gram.Api;
        let res;
        try {
            res = await client.invoke(new Api.messages.GetStickerSet({
                stickerset: new Api.InputStickerSetShortName({ shortName }),
                hash: 0,
            }));
        } catch (e) {
            throw new Error("Sticker pack not found or not accessible (" + safeErr(e) + "). Check the link: .tstickers https://t.me/addstickers/<pack>");
        }
        packDownloadTimes.push(Date.now());
        const set = (res && res.set) || {};
        const docs = (res && res.documents) || [];
        if (!docs.length) throw new Error("That sticker pack is empty or could not be read.");
        const title = String(set.title || shortName);
        if (typeof o.onPack === "function") {
            try { await o.onPack({ title, total: docs.length }); } catch (e) {}
        }

        const results = new Array(docs.length).fill(undefined);
        let failed = 0, tgsCount = 0, tgsConverted = 0, animatedCount = 0, compressed = 0;

        // Ordered streaming emit: stickers leave in pack order as
        // soon as they and everything before them are ready.
        let nextEmit = 0;
        let emitChain = Promise.resolve();
        const emitReady = () => {
            emitChain = emitChain.then(async () => {
                while (nextEmit < docs.length && results[nextEmit] !== undefined) {
                    const sticker = results[nextEmit];
                    const index = nextEmit;
                    nextEmit++;
                    if (sticker && typeof o.onSticker === "function") {
                        try { await o.onSticker(sticker, index); } catch (e) {}
                    }
                }
            });
            return emitChain;
        };

        async function processDoc(doc) {
            const mime = String(doc.mimeType || "");
            const size = Number(doc.size || 0);
            if (size > STICKER_DOWNLOAD_CAP) return null;
            let buffer;
            try {
                buffer = await Promise.race([
                    client.downloadMedia(doc, {}),
                    new Promise((_, rej) => setTimeout(() => rej(new Error("download timed out")), MEDIA_DOWNLOAD_TIMEOUT_MS)),
                ]);
            } catch (e) { return null; }
            if (buffer && !Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
            if (!buffer || !buffer.length) return null;
            const originalBytes = buffer.length;
            let animated = false, out = null;
            if (mime === "video/webm") {
                animated = true; animatedCount++;
                out = await webmToAnimatedSticker(buffer).catch(() => null);
            } else if (mime === "application/x-tgsticker") {
                animated = true; tgsCount++;
                out = await tgsToAnimatedSticker(buffer).catch(() => null);
                if (out) tgsConverted++;
            } else if (mime.startsWith("image/")) {
                out = await compressStaticSticker(buffer, mime).catch(() => null);
            }
            if (!out || !out.length || out.length > STICKER_SEND_CAP) return null;
            if (out.length < originalBytes) compressed++;
            return { buffer: out, ext: "webp", animated, mime };
        }

        // Bounded-concurrency workers: parallel download + convert
        // without spiking memory/CPU on a big pack.
        const CONCURRENCY = 4;
        let cursor = 0;
        async function worker() {
            while (cursor < docs.length) {
                const index = cursor++;
                let sticker = null;
                try { sticker = await processDoc(docs[index]); } catch (e) { sticker = null; }
                if (!sticker) failed++;
                results[index] = sticker;
                emitReady();
            }
        }
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, docs.length) }, worker));
        await emitChain;
        const stickers = results.filter(Boolean);
        if (!stickers.length) throw new Error("No stickers could be downloaded from that pack (unavailable or conversion failed).");
        return {
            title,
            shortName: String(set.shortName || shortName),
            total: docs.length,
            stickers, failed, skipped: failed,
            tgsCount, tgsConverted, tgsFailed: tgsCount - tgsConverted, animatedCount, compressed,
            account: label, username: (tgMe && tgMe.username) || "",
        };
    }

    function status() {
        const m = mode();
        const flow = loginFlowAlive();
        const creds = apiCreds();
        return {
            account: label,
            label,
            cmd,
            tokenEnv: cfg.tokenEnv,
            mode: m,
            configured: Boolean(m),
            loggedIn: m === "userbot" ? tgReady : Boolean(botInfo),
            username: m === "userbot" ? (tgMe && tgMe.username) || "" : (botInfo && botInfo.username) || "",
            chat: chatCache && chatMode === m ? chatCache : null,
            loginStage: flow ? flow.stage : null,
            hasSession: m === "userbot" ? Boolean(readSession()) : false,
            apiCreds: creds.state,
            apiCredsSource: creds.source || "",
            apiIdEnv: creds.idEnv || cfg.apiIdEnv,
            apiHashEnv: creds.hashEnv || cfg.apiHashEnv,
        };
    }

    function start(sock) {
        sockRef = sock;
        if (started) return;
        started = true;
        loadState();
        const m = mode();
        if (!m) {
            if (apiCreds().state === "partial") console.log(logTag + " API credentials incomplete — set both " + apiCreds().idEnv + " and " + apiCreds().hashEnv + ", bridge idle.");
            else if (cfg.logWhenIdle) console.log(logTag + " no Telegram env set — bridge idle, " + cmd + " will explain.");
            return;
        }
        if (m === "userbot") {
            // Accounts 2/3 stay quiet until they have a session, so
            // an unused extra account does not hold a connection open.
            if (!cfg.autoConnectWithoutSession && !readSession()) {
                console.log(logTag + " no bot token or session yet — waiting for " + cfg.tokenEnv + " env or " + cmd + " login in private chat.");
                return;
            }
            connectUserbot().catch((e) => console.error(logTag + " userbot start failed:", e.message));
            return;
        }
        api("getMe", {}).then((me) => {
            botInfo = me ? { id: me.id, username: me.username } : null;
            if (me && me.id != null) sharedBotIds.add(String(me.id));
            console.log(logTag + " ready as @" + ((me && me.username) || "bot"));
            discoverChat().then((ch) => { if (ch) console.log(logTag + " chat " + ch.title); }).catch(() => {});
        }).catch((e) => console.error(logTag + " getMe failed:", e.message));
        pollLoop().catch((e) => console.error(logTag + " poll failed:", e.message));
    }

    return {
        label, cmd, mode, configured, status, start, apiCredsState: () => apiCreds().state, apiCredsSource: () => apiCreds().source || "",
        sendToTelegram, send: sendToTelegram, discoverChat, listChats, setChat,
        startLogin, submitCode, submitPassword, logoutUserbot,
        relayToWhatsApp, relayUserMessage, fetchStickerPack,
        // test hooks
        _setChat: (c, m) => { chatCache = c; chatMode = m || mode(); },
        _rememberChat: rememberChat,
        _setTgClient: (c, ready) => { tgClient = c; tgReady = Boolean(ready); },
        _userMediaInfo: userMediaInfo,
        _botMediaInfo: botMediaInfo,
        _reset: () => {
            started = false; polling = false; offset = 0; chatCache = null; chatMode = null;
            botInfo = null; lastSendAt = 0; lastRelayAt = 0; knownChats = new Map(); sendTimes = []; relayTimes = [];
            relayedIds = new Set(); tgClient = null; tgMe = null;
            tgReady = false; tgConnecting = null; handlerRegistered = false; loginFlow = null; loginCodeTimes = [];
        },
    };
}

const account1 = createBridge({
    label: "Telegram",
    cmd: ".t",
    logTag: "[telegramBridge]",
    statePath: process.env.TELEGRAM_STATE_PATH || path.join(__dirname, "telegramChat.json"),
    sessionPath: process.env.TELEGRAM_SESSION_PATH || path.join(__dirname, "telegramSession.txt"),
    sessionEnv: "TELEGRAM_SESSION",
    chatEnv: "TELEGRAM_CHAT_ID",
    tokenEnv: "TELEGRAM_BOT_TOKEN",
    tokenEnvAlt: "TELEGRAM_TOKEN",
    modeEnv: "TELEGRAM_MODE",
    apiIdEnv: "TELEGRAM_API_ID",
    apiHashEnv: "TELEGRAM_API_HASH",
    autoConnectWithoutSession: true,
    logWhenIdle: true,
});

const account2 = createBridge({
    label: "Telegram2",
    cmd: ".t2",
    logTag: "[telegramBridge2]",
    statePath: process.env.TELEGRAM_STATE_PATH_2 || path.join(__dirname, "telegramChat2.json"),
    sessionPath: process.env.TELEGRAM_SESSION_PATH_2 || path.join(__dirname, "telegramSession2.txt"),
    sessionEnv: "TELEGRAM_SESSION_2",
    chatEnv: "TELEGRAM_CHAT_ID_2",
    tokenEnv: "TELEGRAM_BOT_TOKEN_2",
    tokenEnvAlt: "",
    modeEnv: "TELEGRAM_MODE_2",
    apiIdEnv: "TELEGRAM_API_ID_2",
    apiHashEnv: "TELEGRAM_API_HASH_2",
    apiIdFallbackEnv: "TELEGRAM_API_ID",
    apiHashFallbackEnv: "TELEGRAM_API_HASH",
    autoConnectWithoutSession: false,
    logWhenIdle: false,
});

const account3 = createBridge({
    label: "Telegram3",
    cmd: ".t3",
    logTag: "[telegramBridge3]",
    statePath: process.env.TELEGRAM_STATE_PATH_3 || path.join(__dirname, "telegramChat3.json"),
    sessionPath: process.env.TELEGRAM_SESSION_PATH_3 || path.join(__dirname, "telegramSession3.txt"),
    sessionEnv: "TELEGRAM_SESSION_3",
    chatEnv: "TELEGRAM_CHAT_ID_3",
    tokenEnv: "TELEGRAM_BOT_TOKEN_3",
    tokenEnvAlt: "",
    modeEnv: "TELEGRAM_MODE_3",
    apiIdEnv: "TELEGRAM_API_ID_3",
    apiHashEnv: "TELEGRAM_API_HASH_3",
    apiIdFallbackEnv: "TELEGRAM_API_ID",
    apiHashFallbackEnv: "TELEGRAM_API_HASH",
    autoConnectWithoutSession: false,
    logWhenIdle: false,
});

const accounts = [account1, account2, account3];

function getBridge(n) {
    const i = Number(n);
    return i === 2 ? account2 : i === 3 ? account3 : account1;
}

// Clean multi-send contract (e.g. utils/bridgeSend.js / .all):
// sendToTelegramAccount(1|2|3, text) -> {chat, messageId}, with the
// same per-account caps/pacing and shared loop guard as .t/.t2/.t3.
// An unknown account number is an honest error, never a silent
// send through account 1.
async function sendToTelegramAccount(n, text) {
    const i = Number(n);
    if (i !== 1 && i !== 2 && i !== 3) throw new Error("Unknown Telegram account: " + n + " (use 1, 2 or 3).");
    return accounts[i - 1].sendToTelegram(text);
}

// Bridge-status contract: one status object per account, in
// .t / .t2 / .t3 order. Each carries {account, label, cmd,
// tokenEnv, mode, configured, loggedIn, username, chat,
// loginStage, hasSession, apiCreds, apiCredsSource, apiIdEnv,
// apiHashEnv} — commands/bridge.js can render telegram3 from
// statusAll()[2] or account3.status() directly.
function statusAll() {
    return accounts.map((a) => a.status());
}

function startTelegramBridge(sock) {
    sockRef = sock;
    account1.start(sock);
    account2.start(sock);
    account3.start(sock);
}

module.exports = {
    // Account 1 (original exports, unchanged behaviour)
    startTelegramBridge,
    sendToTelegram: account1.sendToTelegram,
    discoverChat: account1.discoverChat,
    listChats: account1.listChats,
    setChat: account1.setChat,
    configured: account1.configured,
    mode: account1.mode,
    status: account1.status,
    startLogin: account1.startLogin,
    submitCode: account1.submitCode,
    submitPassword: account1.submitPassword,
    logoutUserbot: account1.logoutUserbot,
    relayToWhatsApp: account1.relayToWhatsApp,
    relayUserMessage: account1.relayUserMessage,
    // Accounts 2/3 + instance access
    account1,
    account2,
    account3,
    telegram2: account2,
    telegram3: account3,
    accounts,
    getBridge,
    sendToTelegramAccount,
    sendToTelegram3: account3.sendToTelegram,
    statusAll,
    // bridgeMedia sends audio through its own short-lived client;
    // it records the sent message id here so the relay loop guard
    // recognises the post on every account.
    noteSentId: (chatId, messageId) => {
        if (chatId == null || messageId == null) return;
        sharedSentIds.add(String(chatId) + ":" + messageId);
        sharedSentIds = trimSet(sharedSentIds, 400);
    },
    // test hooks
    _compressStaticSticker: compressStaticSticker,
    _webmToAnimatedSticker: webmToAnimatedSticker,
    _setSock: (s) => { sockRef = s; },
    _setChat: account1._setChat,
    _rememberChat: account1._rememberChat,
    _setGramLoader: (fn) => { gramLoader = fn; },
    _setAutoTranslate: (fn) => { autoTranslateOverride = fn || null; },
    _reset: () => {
        account1._reset();
        account2._reset();
        account3._reset();
        sharedSentIds = new Set();
        sharedRelayedKeys = new Set();
        ownAccountIds = new Set();
        sharedBotIds = new Set();
        bridgeEcho._reset();
    },
};
