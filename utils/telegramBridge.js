// telegramBridge.js — Hope Bot WhatsApp <-> Telegram bridge (same bot).
// WA -> Telegram: `.telegram <message>` posts to the chosen chat.
// Telegram -> WA: messages in that chat relay to Syndicate group.
// Token lives ONLY in deployment env: TELEGRAM_BOT_TOKEN (TELEGRAM_TOKEN
// also accepted). Chat choice: owner-set saved choice
// (utils/telegramChat.json, survives restart) > TELEGRAM_CHAT_ID env >
// first chat the bot sees a message in. No token yet = bridge idle.
// Never log the token (it sits in the API URL — never print URLs).
const fs = require("fs");
const path = require("path");
const SYNDICATE_JID = process.env.WA_SYNDICATE_JID || "";
const STATE_PATH = process.env.TELEGRAM_STATE_PATH || path.join(__dirname, "telegramChat.json");
let sockRef = null;
let started = false;
let polling = false;
let offset = 0;
let chatCache = null; // {id, title, type}
let botInfo = null; // {id, username}
let lastSendAt = 0;
let knownChats = new Map(); // id -> {id, title, type}

function token() {
    return String(process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_TOKEN || "").trim();
}
function configured() { return Boolean(token()); }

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

function loadState() {
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && s.chat && s.chat.id) chatCache = { id: String(s.chat.id), title: String(s.chat.title || "chat"), type: String(s.chat.type || "") };
        if (s && Number.isFinite(s.offset)) offset = s.offset;
        if (s && Array.isArray(s.knownChats)) for (const c of s.knownChats) if (c && c.id) knownChats.set(String(c.id), c);
    } catch (e) {}
}
function saveState() {
    try {
        const data = { chat: chatCache, offset, knownChats: [...knownChats.values()].slice(-50) };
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

// Chats the bot has seen messages in (for .telegram chats / set).
function listChats() {
    return [...knownChats.values()].sort((a, b) => a.title.localeCompare(b.title));
}

// Owner choice by number (from .telegram chats) or raw chat id.
async function setChat(selector) {
    const sel = String(selector || "").trim();
    if (!sel) throw new Error("Usage: .telegram set <number or chat id>");
    let pick = null;
    const chats = listChats();
    if (/^\d+$/.test(sel) && chats[Number(sel) - 1]) pick = chats[Number(sel) - 1];
    if (!pick && /^-?\d+$/.test(sel)) {
        const known = knownChats.get(sel);
        if (known) pick = known;
        else {
            const chat = await api("getChat", { chat_id: sel }).catch(() => null);
            if (chat) pick = rememberChat(chat);
        }
    }
    if (!pick) throw new Error("Chat not found: " + sel + ". Send a message in the Telegram chat first, then use .telegram chats.");
    chatCache = pick;
    saveState();
    console.log("[telegramBridge] chat set to " + pick.title + " (" + pick.type + ")");
    return chatCache;
}

async function discoverChat() {
    if (chatCache) return chatCache;
    const envId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
    if (envId) {
        const known = knownChats.get(envId);
        if (known) { chatCache = known; return chatCache; }
        const chat = await api("getChat", { chat_id: envId }).catch(() => null);
        chatCache = chat ? rememberChat(chat) : { id: envId, title: "chat", type: "" };
        saveState();
        return chatCache;
    }
    return null;
}

async function sendToTelegram(text) {
    if (!configured()) throw new Error("Telegram token is not set on the deployment (TELEGRAM_BOT_TOKEN env).");
    const chat = await discoverChat();
    if (!chat) throw new Error("No Telegram chat chosen yet. Add the bot to a Telegram group, send a message there, then use .telegram chats and .telegram set <number>.");
    const wait = Math.max(0, 2000 - (Date.now() - lastSendAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastSendAt = Date.now();
    const out = await api("sendMessage", { chat_id: chat.id, text: String(text).slice(0, 4000) });
    return { chat, messageId: out && out.message_id };
}

async function relayToWhatsApp(message) {
    if (!sockRef || !message || !message.chat) return;
    const entry = rememberChat(message.chat);
    if (!chatCache) { chatCache = entry; saveState(); console.log("[telegramBridge] chat auto-set to " + entry.title); }
    if (String(message.chat.id) !== String(chatCache.id)) { saveState(); return; }
    if (message.from && (message.from.is_bot || (botInfo && String(message.from.id) === String(botInfo.id)))) return;
    const content = String(message.text || message.caption || "").trim();
    if (!content) return;
    const name = (message.from && ([message.from.first_name, message.from.last_name].filter(Boolean).join(" ") || message.from.username)) || "Telegram";
    await sockRef.sendMessage(SYNDICATE_JID, { text: "✈️ Telegram [" + chatCache.title + "] " + name + ": " + content.slice(0, 1500) });
    console.log("[telegramBridge] Telegram -> WA relayed (" + content.length + " chars)");
}

async function pollLoop() {
    if (polling) return;
    polling = true;
    let failures = 0;
    while (configured()) {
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

function startTelegramBridge(sock) {
    sockRef = sock;
    if (started) return;
    started = true;
    loadState();
    if (!configured()) { console.log("[telegramBridge] TELEGRAM_BOT_TOKEN not set — bridge idle, .telegram will explain."); return; }
    api("getMe", {}).then((me) => {
        botInfo = me ? { id: me.id, username: me.username } : null;
        console.log("[telegramBridge] ready as @" + ((me && me.username) || "bot"));
        discoverChat().then((ch) => { if (ch) console.log("[telegramBridge] chat " + ch.title); }).catch(() => {});
    }).catch((e) => console.error("[telegramBridge] getMe failed:", e.message));
    pollLoop().catch((e) => console.error("[telegramBridge] poll failed:", e.message));
}

module.exports = { startTelegramBridge, sendToTelegram, discoverChat, listChats, setChat, configured, relayToWhatsApp, _setSock: (s) => { sockRef = s; }, _setChat: (c) => { chatCache = c; }, _rememberChat: rememberChat };
