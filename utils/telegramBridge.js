// telegramBridge.js — Hope Bot WhatsApp <-> Telegram bridge (same bot).
//
// Two modes, userbot wins when both are configured:
//  1) Own-account userbot (MTProto, GramJS): TELEGRAM_API_ID +
//     TELEGRAM_API_HASH env (from my.telegram.org). Login is owner-only
//     from WhatsApp private chat: .telegram login <phone>, then
//     .telegram code <code>, and .telegram password <2FA> if asked.
//     The session string is saved to utils/telegramSession.txt
//     (gitignored, never logged, never in backups) or read from the
//     TELEGRAM_SESSION env. The GramJS package is lazy-required, so a
//     deployment without it (or without the env) stays idle and honest
//     instead of crashing.
//  2) BotFather bot (backward compatible): TELEGRAM_BOT_TOKEN env
//     (TELEGRAM_TOKEN also accepted).
//
// WA -> Telegram: `.telegram <message>` posts to the chosen chat.
// Telegram -> WA: messages in that chat relay to the Syndicate group.
// Chat choice: owner-set saved choice (utils/telegramChat.json) >
// TELEGRAM_CHAT_ID env > (bot mode only) first chat the bot sees.
// Never log the token, API hash, login code, password or session.
const fs = require("fs");
const path = require("path");
const SYNDICATE_JID = process.env.WA_SYNDICATE_JID || "";
const STATE_PATH = process.env.TELEGRAM_STATE_PATH || path.join(__dirname, "telegramChat.json");
const SESSION_PATH = process.env.TELEGRAM_SESSION_PATH || path.join(__dirname, "telegramSession.txt");

const SEND_GAP_MS = 2000;          // pacing between WA -> Telegram sends
const SEND_CAP_PER_HOUR = 30;      // ban-protection caps
const RELAY_CAP_PER_HOUR = 30;
const LOGIN_CODE_CAP_PER_HOUR = 3; // code requests per hour
const LOGIN_TRIES_CAP = 5;         // wrong code/password tries per flow
const LOGIN_FLOW_TTL_MS = 10 * 60 * 1000;

let sockRef = null;
let started = false;
let polling = false;
let offset = 0;
let chatCache = null; // {id, title, type}
let chatMode = null;  // mode the saved chat belongs to ("userbot"|"bot")
let botInfo = null;   // {id, username} (bot mode)
let lastSendAt = 0;
let knownChats = new Map(); // id -> {id, title, type}
let sendTimes = [];
let relayTimes = [];
let relayedIds = new Set(); // dedupe Telegram -> WA
let sentIds = new Set();    // own sent message ids (loop guard)

// ---- userbot state ----
let gramLoader = null;      // injectable for tests
let tgClient = null;
let tgMe = null;            // {id, username, firstName}
let tgReady = false;
let tgConnecting = null;
let handlerRegistered = false;
let loginFlow = null;       // {stage, phone, phoneCodeHash, tries, expiresAt}
let loginCodeTimes = [];

function token() {
    return String(process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_TOKEN || "").trim();
}
function apiId() {
    const n = Number(String(process.env.TELEGRAM_API_ID || "").trim());
    return Number.isInteger(n) && n > 0 ? n : 0;
}
function apiHash() {
    return String(process.env.TELEGRAM_API_HASH || "").trim();
}
function mode() {
    if (apiId() && apiHash()) return "userbot";
    if (token()) return "bot";
    return null;
}
function configured() { return Boolean(mode()); }

function withinCap(times, cap) {
    const cutoff = Date.now() - 3600 * 1000;
    while (times.length && times[0] < cutoff) times.shift();
    return times.length < cap;
}

// ---------------- shared state ----------------
function loadState() {
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && s.chat && s.chat.id) {
            chatCache = { id: String(s.chat.id), title: String(s.chat.title || "chat"), type: String(s.chat.type || "") };
            chatMode = s.chatMode || "bot"; // state files from before userbot mode
        }
        if (s && Number.isFinite(s.offset)) offset = s.offset;
        if (s && Array.isArray(s.knownChats)) for (const c of s.knownChats) if (c && c.id) knownChats.set(String(c.id), c);
    } catch (e) {}
}
function saveState() {
    try {
        const data = { chat: chatCache, chatMode, offset, knownChats: [...knownChats.values()].slice(-50) };
        fs.writeFileSync(STATE_PATH + ".tmp", JSON.stringify(data));
        fs.renameSync(STATE_PATH + ".tmp", STATE_PATH);
    } catch (e) { console.error("[telegramBridge] save state failed:", e.message); }
}

function chatTitle(chat) {
    return chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(" ") || chat.username || "chat";
}
function rememberChat(chat) {
    if (!chat || chat.id == null) return null;
    const entry = { id: String(chat.id), title: chatTitle(chat), type: String(chat.type || "") };
    knownChats.set(entry.id, entry);
    return entry;
}

// Chats available for .telegram chats / set. In userbot mode this
// refreshes from the account's dialog list when logged in.
async function listChats() {
    if (mode() === "userbot" && tgReady && tgClient) {
        try {
            const dialogs = await tgClient.getDialogs({ limit: 50 });
            for (const d of dialogs || []) {
                if (!d || d.id == null) continue;
                rememberChat({
                    id: String(d.id),
                    title: d.title || d.name || "chat",
                    type: d.isChannel ? "channel" : d.isGroup ? "group" : "private",
                });
            }
            saveState();
        } catch (e) { console.error("[telegramBridge] getDialogs failed:", e.message); }
    }
    return [...knownChats.values()].sort((a, b) => a.title.localeCompare(b.title));
}

// Owner choice by number (from .telegram chats) or raw chat id.
async function setChat(selector) {
    const sel = String(selector || "").trim();
    if (!sel) throw new Error("Usage: .telegram set <number or chat id>");
    let pick = null;
    const chats = await listChats();
    if (/^\d+$/.test(sel) && chats[Number(sel) - 1]) pick = chats[Number(sel) - 1];
    if (!pick && /^-?\d+$/.test(sel)) {
        const known = knownChats.get(sel);
        if (known) pick = known;
        else if (mode() === "userbot") {
            if (!tgReady) throw new Error("Telegram account is not logged in yet. Use .telegram login <phone> in private chat first.");
            const entity = await tgClient.getEntity(sel).catch(() => null);
            if (entity) {
                pick = rememberChat({
                    id: sel,
                    title: entity.title || [entity.firstName, entity.lastName].filter(Boolean).join(" ") || entity.username || "chat",
                    type: entity.className === "Channel" ? "channel" : entity.className === "Chat" ? "group" : "private",
                });
            }
        } else {
            const chat = await api("getChat", { chat_id: sel }).catch(() => null);
            if (chat) pick = rememberChat(chat);
        }
    }
    if (!pick) throw new Error("Chat not found: " + sel + ". Use .telegram chats to see the list first.");
    chatCache = pick;
    chatMode = mode();
    saveState();
    console.log("[telegramBridge] chat set to " + pick.title + " (" + pick.type + ")");
    return chatCache;
}

async function discoverChat() {
    const m = mode();
    if (chatCache && chatMode === m) return chatCache;
    const envId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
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
        throw new Error("Telegram send limit reached for this hour (ban protection). Try again later.");
    }
    const wait = Math.max(0, SEND_GAP_MS - (Date.now() - lastSendAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastSendAt = Date.now();
    sendTimes.push(lastSendAt);
}

async function sendToTelegram(text) {
    const m = mode();
    if (!m) throw new Error("Telegram is not configured on the deployment (TELEGRAM_API_ID + TELEGRAM_API_HASH, or TELEGRAM_BOT_TOKEN).");
    const chat = await discoverChat();
    if (!chat) throw new Error(m === "userbot"
        ? "No Telegram chat chosen yet. Use .telegram chats, then .telegram set <number>."
        : "No Telegram chat chosen yet. Add the bot to a Telegram group, send a message there, then use .telegram chats and .telegram set <number>.");
    await paceSend();
    const body = String(text).slice(0, 4000);
    if (m === "userbot") {
        if (!tgReady || !tgClient) throw new Error("Telegram account is not logged in yet. Use .telegram login <phone> in private chat first.");
        const out = await tgClient.sendMessage(chat.id, { message: body });
        if (out && out.id != null) {
            sentIds.add(chat.id + ":" + out.id);
            if (sentIds.size > 200) sentIds = new Set([...sentIds].slice(-100));
        }
        return { chat, messageId: out && out.id };
    }
    const out = await api("sendMessage", { chat_id: chat.id, text: body });
    return { chat, messageId: out && out.message_id };
}

async function relayTextToWhatsApp(chatTitleText, name, content) {
    if (!sockRef || !SYNDICATE_JID) return false;
    if (!withinCap(relayTimes, RELAY_CAP_PER_HOUR)) return false;
    relayTimes.push(Date.now());
    await sockRef.sendMessage(SYNDICATE_JID, { text: "✈️ Telegram [" + chatTitleText + "] " + name + ": " + content.slice(0, 1500) });
    console.log("[telegramBridge] Telegram -> WA relayed (" + content.length + " chars)");
    return true;
}

// ---------------- BotFather bot mode ----------------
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

async function relayToWhatsApp(message) {
    if (!sockRef || !message || !message.chat) return;
    const entry = rememberChat(message.chat);
    if (!chatCache || chatMode !== "bot") { chatCache = entry; chatMode = "bot"; saveState(); console.log("[telegramBridge] chat auto-set to " + entry.title); }
    if (String(message.chat.id) !== String(chatCache.id)) { saveState(); return; }
    if (message.from && (message.from.is_bot || (botInfo && String(message.from.id) === String(botInfo.id)))) return;
    const content = String(message.text || message.caption || "").trim();
    if (!content) return;
    const dedupeKey = "bot:" + message.chat.id + ":" + message.message_id;
    if (relayedIds.has(dedupeKey)) return;
    relayedIds.add(dedupeKey);
    if (relayedIds.size > 200) relayedIds = new Set([...relayedIds].slice(-100));
    const name = (message.from && ([message.from.first_name, message.from.last_name].filter(Boolean).join(" ") || message.from.username)) || "Telegram";
    await relayTextToWhatsApp(chatCache.title, name, content);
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
                if (u.message) await relayToWhatsApp(u.message).catch((e) => console.error("[telegramBridge] relay failed:", e.message));
            }
            if ((updates || []).length) saveState();
        } catch (e) {
            if (e.status === 401 || e.status === 404) {
                console.error("[telegramBridge] token rejected (HTTP " + e.status + ") — polling stopped. Check TELEGRAM_BOT_TOKEN.");
                break;
            }
            if (e.status === 409) {
                console.error("[telegramBridge] another instance is polling this bot (HTTP 409) — retrying slowly.");
            }
            failures++;
            const delay = Math.min(60000, 5000 * failures);
            await new Promise((r) => setTimeout(r, delay));
        }
    }
    polling = false;
}

// ---------------- own-account userbot mode (GramJS) ----------------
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

function readSession() {
    const envSession = String(process.env.TELEGRAM_SESSION || "").trim();
    if (envSession) return envSession;
    try { return fs.readFileSync(SESSION_PATH, "utf8").trim(); } catch (e) { return ""; }
}
function saveSession(sessionString) {
    if (!sessionString) return;
    try {
        fs.writeFileSync(SESSION_PATH, sessionString, { mode: 0o600 });
        try { fs.chmodSync(SESSION_PATH, 0o600); } catch (e) {}
    } catch (e) { console.error("[telegramBridge] save session failed:", e.message); }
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
        appVersion: "1.0.3",
    };
    if (gram.Logger && gram.LogLevel) opts.baseLogger = new gram.Logger(gram.LogLevel.ERROR);
    tgClient = new gram.TelegramClient(new gram.StringSession(readSession()), apiId(), apiHash(), opts);
    tgClient._gram = gram;
    return tgClient;
}

async function connectUserbot() {
    const client = ensureClient();
    if (tgReady) return client;
    if (tgConnecting) return tgConnecting;
    tgConnecting = (async () => {
        await client.connect();
        const me = await client.getMe().catch(() => null);
        if (me) {
            tgMe = { id: String(me.id), username: me.username || "", firstName: me.firstName || "" };
            tgReady = true;
            registerHandler(client);
            console.log("[telegramBridge] userbot ready" + (tgMe.username ? " as @" + tgMe.username : ""));
        } else {
            console.log("[telegramBridge] userbot env set, no session yet — waiting for .telegram login in private chat.");
        }
        return client;
    })();
    try { return await tgConnecting; } finally { tgConnecting = null; }
}

function registerHandler(client) {
    if (handlerRegistered) return;
    const gram = client._gram;
    client.addEventHandler((event) => {
        relayUserMessage(event && event.message).catch((e) => console.error("[telegramBridge] relay failed:", e.message));
    }, new gram.NewMessage({ incoming: true }));
    handlerRegistered = true;
}

// Telegram (own account) -> WhatsApp. Loop guards: outgoing messages,
// messages this bridge itself sent, other chats, duplicates.
async function relayUserMessage(message) {
    if (!sockRef || !message) return;
    if (message.out) return;
    const chatId = message.chatId != null ? String(message.chatId) : "";
    if (!chatId || !chatCache || chatMode !== "userbot") return;
    if (chatId !== String(chatCache.id)) return;
    if (message.id != null && sentIds.has(chatId + ":" + message.id)) return;
    if (tgMe && message.senderId != null && String(message.senderId) === tgMe.id) return;
    const content = String(message.message || message.text || "").trim();
    if (!content) return;
    const dedupeKey = "user:" + chatId + ":" + message.id;
    if (relayedIds.has(dedupeKey)) return;
    relayedIds.add(dedupeKey);
    if (relayedIds.size > 200) relayedIds = new Set([...relayedIds].slice(-100));
    let name = "Telegram";
    try {
        const sender = typeof message.getSender === "function" ? await message.getSender() : null;
        if (sender) name = [sender.firstName, sender.lastName].filter(Boolean).join(" ") || sender.username || sender.title || name;
    } catch (e) {}
    await relayTextToWhatsApp(chatCache.title, name, content);
}

function maskPhone(phone) {
    const d = String(phone || "").replace(/\D/g, "");
    return d.length > 4 ? "+" + d.slice(0, 2) + "•••" + d.slice(-2) : "your number";
}

function loginFlowAlive() {
    if (loginFlow && Date.now() > loginFlow.expiresAt) loginFlow = null;
    return loginFlow;
}

// Step 1: .telegram login <phone> — request the login code.
async function startLogin(phoneRaw) {
    if (mode() !== "userbot") throw new Error("Own-account mode needs TELEGRAM_API_ID + TELEGRAM_API_HASH set on the deployment first.");
    const phone = String(phoneRaw || "").replace(/[\s()-]/g, "");
    if (!/^\+\d{7,15}$/.test(phone)) throw new Error("Usage: .telegram login +<country code><number> (example format: +39xxxxxxxxx)");
    if (!withinCap(loginCodeTimes, LOGIN_CODE_CAP_PER_HOUR)) {
        throw new Error("Too many login code requests this hour (ban protection). Wait a while, then try .telegram login again.");
    }
    const client = ensureClient();
    await client.connect();
    loginCodeTimes.push(Date.now());
    let result;
    try {
        result = await client.sendCode({ apiId: apiId(), apiHash: apiHash() }, phone);
    } catch (e) {
        throw new Error("Telegram refused the code request (" + safeErr(e) + "). Check the number and try again later.");
    }
    loginFlow = { stage: "code", phone, phoneCodeHash: result.phoneCodeHash, tries: 0, expiresAt: Date.now() + LOGIN_FLOW_TTL_MS };
    return { phoneMasked: maskPhone(phone), viaApp: Boolean(result.isCodeViaApp) };
}

function safeErr(e) {
    // Telegram error codes only — never echo codes/passwords/session.
    return String((e && (e.errorMessage || e.message)) || "error").slice(0, 80);
}

async function finishLogin(client) {
    loginFlow = null;
    try { saveSession(client.session.save()); } catch (e) {}
    const me = await client.getMe().catch(() => null);
    if (me) tgMe = { id: String(me.id), username: me.username || "", firstName: me.firstName || "" };
    tgReady = true;
    registerHandler(client);
    console.log("[telegramBridge] userbot logged in" + (tgMe && tgMe.username ? " as @" + tgMe.username : ""));
    return tgMe;
}

// Step 2: .telegram code <code>
async function submitCode(codeRaw) {
    const flow = loginFlowAlive();
    if (!flow || flow.stage !== "code") throw new Error("No login in progress. Start with .telegram login +<number> in private chat.");
    const code = String(codeRaw || "").replace(/\D/g, "");
    if (!code) throw new Error("Usage: .telegram code <the code Telegram sent you>");
    if (++flow.tries > LOGIN_TRIES_CAP) { loginFlow = null; throw new Error("Too many wrong tries. Start again with .telegram login +<number>."); }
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
        throw new Error("Login code not accepted (" + safeErr(e) + "). Check the code and send .telegram code <code> again.");
    }
    const me = await finishLogin(client);
    return { needPassword: false, me };
}

// Step 3 (only with 2FA): .telegram password <password>
async function submitPassword(passwordRaw) {
    const flow = loginFlowAlive();
    if (!flow || flow.stage !== "password") throw new Error("No password step in progress. Start with .telegram login +<number> in private chat.");
    const password = String(passwordRaw || "");
    if (!password) throw new Error("Usage: .telegram password <your Telegram 2FA password>");
    if (++flow.tries > LOGIN_TRIES_CAP) { loginFlow = null; throw new Error("Too many wrong tries. Start again with .telegram login +<number>."); }
    const client = ensureClient();
    const gram = client._gram;
    try {
        const pwd = await client.invoke(new gram.Api.account.GetPassword());
        const check = await gram.computeCheck(pwd, password);
        await client.invoke(new gram.Api.auth.CheckPassword({ password: check }));
    } catch (e) {
        throw new Error("Password not accepted (" + safeErr(e) + "). Send .telegram password <password> again.");
    }
    const me = await finishLogin(client);
    return { me };
}

async function logoutUserbot() {
    const client = tgClient;
    loginFlow = null;
    tgReady = false;
    tgMe = null;
    handlerRegistered = false;
    if (client) {
        try { await client.invoke(new client._gram.Api.auth.LogOut()); } catch (e) {}
        try { await client.disconnect(); } catch (e) {}
    }
    tgClient = null;
    try { fs.unlinkSync(SESSION_PATH); } catch (e) {}
    console.log("[telegramBridge] userbot logged out, local session removed");
}

function status() {
    const m = mode();
    const flow = loginFlowAlive();
    return {
        mode: m,
        configured: Boolean(m),
        loggedIn: m === "userbot" ? tgReady : Boolean(botInfo),
        username: m === "userbot" ? (tgMe && tgMe.username) || "" : (botInfo && botInfo.username) || "",
        chat: chatCache && chatMode === m ? chatCache : null,
        loginStage: flow ? flow.stage : null,
        hasSession: m === "userbot" ? Boolean(readSession()) : false,
    };
}

function startTelegramBridge(sock) {
    sockRef = sock;
    if (started) return;
    started = true;
    loadState();
    const m = mode();
    if (!m) { console.log("[telegramBridge] no Telegram env set — bridge idle, .telegram will explain."); return; }
    if (m === "userbot") {
        connectUserbot().catch((e) => console.error("[telegramBridge] userbot start failed:", e.message));
        return;
    }
    api("getMe", {}).then((me) => {
        botInfo = me ? { id: me.id, username: me.username } : null;
        console.log("[telegramBridge] ready as @" + ((me && me.username) || "bot"));
        discoverChat().then((ch) => { if (ch) console.log("[telegramBridge] chat " + ch.title); }).catch(() => {});
    }).catch((e) => console.error("[telegramBridge] getMe failed:", e.message));
    pollLoop().catch((e) => console.error("[telegramBridge] poll failed:", e.message));
}

module.exports = {
    startTelegramBridge, sendToTelegram, discoverChat, listChats, setChat,
    configured, mode, status, startLogin, submitCode, submitPassword,
    logoutUserbot, relayToWhatsApp, relayUserMessage,
    // test hooks
    _setSock: (s) => { sockRef = s; },
    _setChat: (c, m) => { chatCache = c; chatMode = m || mode(); },
    _rememberChat: rememberChat,
    _setGramLoader: (fn) => { gramLoader = fn; },
    _reset: () => {
        started = false; polling = false; offset = 0; chatCache = null; chatMode = null;
        botInfo = null; lastSendAt = 0; knownChats = new Map(); sendTimes = []; relayTimes = [];
        relayedIds = new Set(); sentIds = new Set(); tgClient = null; tgMe = null;
        tgReady = false; tgConnecting = null; handlerRegistered = false; loginFlow = null; loginCodeTimes = [];
    },
};
