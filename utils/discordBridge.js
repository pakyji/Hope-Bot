// discordBridge.js — GAY WhatsApp <-> Discord bridge (same bot).
// WA -> Discord: `.d <message>` posts to the chosen channel.
// Discord -> WA: messages in that channel relay to community group,
// including attachments (photo/video/audio/document), stickers,
// embed title/links/images, and full URLs behind hidden links.
// Media cap 16 MB (WhatsApp limit); bigger files get an honest
// English note with the full link instead. Bot-authored messages
// (TrustMeBro itself / any bot) never relay — loop guard. Duplicate
// message ids are dropped; relays are paced 2s apart, max 30/hour.
// Relay text/caption passes through utils/autoTranslate.js
// maybeTranslate(text) when that module exists (optional require,
// any failure relays the original text unchanged).
// Token lives ONLY in deployment env: DISCORD_TOKEN. Channel choice:
// owner-set saved choice (utils/discordChannel.json, survives restart)
// > DISCORD_CHANNEL_ID env > auto-discover community/general.
// Never log the token.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { getMainGroupJid } = require("./mainGroup");
// Relay target = main group (.setmain), env group as fallback.
function MAIN_GROUP_JID() { return getMainGroupJid(); }
const STATE_PATH = process.env.DISCORD_STATE_PATH || path.join(__dirname, "discordChannel.json");
let sockRef = null;
let ws = null, heartbeat = null, seq = null, reconnects = 0, started = false;
let gatewayReady = false, botUsername = "", botUserId = "";
let channelCache = null; // {id, name, guild}
let lastSendAt = 0;
// Discord -> WA relay guards: duplicate ids, 30/hour cap, 2s pacing.
const MEDIA_CAP_BYTES = 16 * 1024 * 1024; // WhatsApp media limit
const RELAY_CAP_PER_HOUR = 30;
const seenMessageIds = new Set();
let relayTimes = [];
let lastRelayAt = 0;
let relayChain = Promise.resolve();
let autoTranslateLoader = null; // test hook; null = dynamic require

function authHeader() {
    const t = String(process.env.DISCORD_TOKEN || "").trim();
    if (!t) return "";
    return /^Bot\s+/i.test(t) ? t : "Bot " + t;
}
function configured() { return Boolean(authHeader()); }

async function api(method, path, body) {
    const res = await fetch("https://discord.com/api/v10" + path, {
        method,
        headers: { Authorization: authHeader(), "content-type": "application/json", "User-Agent": "DiscordBot (gay-bridge, 1.0)" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error("Discord HTTP " + res.status + (data.message ? ": " + data.message : ""));
    return data;
}

function loadSavedChannel() {
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && s.id && s.name) return { id: String(s.id), name: String(s.name), guild: String(s.guild || "") };
    } catch (e) {}
    return null;
}
function saveChannel(ch) {
    try {
        fs.writeFileSync(STATE_PATH + ".tmp", JSON.stringify(ch));
        fs.renameSync(STATE_PATH + ".tmp", STATE_PATH);
    } catch (e) { console.error("[discordBridge] save channel failed:", e.message); }
}

// All text channels the bot can see, stable order for numbering.
async function listChannels() {
    const guilds = await api("GET", "/users/@me/guilds");
    const out = [];
    for (const g of guilds || []) {
        const chans = await api("GET", "/guilds/" + g.id + "/channels").catch(() => []);
        for (const c of chans || []) {
            if (c.type === 0) out.push({ id: String(c.id), name: c.name, guild: g.name, position: c.position || 0 });
        }
    }
    out.sort((a, b) => a.guild.localeCompare(b.guild) || a.position - b.position || a.name.localeCompare(b.name));
    return out;
}

// Owner choice by number (from .d channels) or channel name.
async function setChannel(selector) {
    const sel = String(selector || "").trim().replace(/^#/, "");
    if (!sel) throw new Error("Usage: .d set <number or channel name>");
    const chans = await listChannels();
    if (!chans.length) throw new Error("No text channels found. Invite the bot to the server first.");
    let pick = null;
    if (/^\d+$/.test(sel)) pick = chans[Number(sel) - 1] || null;
    if (!pick) {
        const low = sel.toLowerCase();
        pick = chans.find((c) => c.name.toLowerCase() === low)
            || chans.find((c) => c.name.toLowerCase().includes(low));
    }
    if (!pick) throw new Error("Channel not found: " + sel + ". Use .d channels to see the list.");
    channelCache = { id: pick.id, name: pick.name, guild: pick.guild };
    saveChannel(channelCache);
    console.log("[discordBridge] channel set to #" + pick.name + " (" + pick.guild + ")");
    return channelCache;
}

async function discoverChannel() {
    if (channelCache) return channelCache;
    const saved = loadSavedChannel();
    if (saved) {
        const ch = await api("GET", "/channels/" + saved.id).catch(() => null);
        if (ch && ch.id) { channelCache = { id: saved.id, name: ch.name || saved.name, guild: saved.guild }; return channelCache; }
        // saved channel gone — fall through to env/auto discovery
    }
    const envId = String(process.env.DISCORD_CHANNEL_ID || "").trim();
    if (envId) {
        const ch = await api("GET", "/channels/" + envId).catch(() => null);
        let guildName = "";
        if (ch && ch.guild_id) {
            const g = await api("GET", "/guilds/" + ch.guild_id).catch(() => null);
            guildName = (g && g.name) || "";
        }
        channelCache = { id: envId, name: (ch && ch.name) || "channel", guild: guildName };
        return channelCache;
    }
    const guilds = await api("GET", "/users/@me/guilds");
    let fallback = null;
    for (const g of guilds || []) {
        const chans = await api("GET", "/guilds/" + g.id + "/channels").catch(() => []);
        const text = (chans || []).filter((c) => c.type === 0);
        const pick = text.find((c) => /community/i.test(c.name)) || text.find((c) => /general/i.test(c.name));
        if (pick) { channelCache = { id: pick.id, name: pick.name, guild: g.name }; return channelCache; }
        if (!fallback && text[0]) fallback = { id: text[0].id, name: text[0].name, guild: g.name };
    }
    if (fallback) { channelCache = fallback; return fallback; }
    throw new Error("Bot is not in any Discord server/channel yet. Invite the bot to the server first.");
}

async function sendToDiscord(text) {
    if (!configured()) throw new Error("Discord token is not set on the deployment (DISCORD_TOKEN env).");
    const wait = Math.max(0, 2000 - (Date.now() - lastSendAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const ch = await discoverChannel();
    lastSendAt = Date.now();
    const out = await api("POST", "/channels/" + ch.id + "/messages", { content: String(text).slice(0, 1900) });
    return { channel: ch, messageId: out.id };
}

// Optional auto-translate: utils/autoTranslate.js is built by a
// parallel slice; contract async maybeTranslate(text) never throws.
// Dynamic require on every call until it loads, so a file that
// appears after startup is picked up; any failure = original text.
let autoTranslateModule = null;
async function translateForRelay(text) {
    const original = String(text || "");
    if (!original.trim()) return original;
    try {
        let mod = autoTranslateModule;
        if (!mod) {
            mod = autoTranslateLoader ? autoTranslateLoader() : require("./autoTranslate");
            if (!autoTranslateLoader) autoTranslateModule = mod;
        }
        if (!mod || typeof mod.maybeTranslate !== "function") return original;
        const out = await mod.maybeTranslate(original);
        return typeof out === "string" && out.trim() ? out : original;
    } catch (e) {
        return original;
    }
}

// Hidden links must survive whole: [label](url) -> "label (url)",
// <url> -> url, and <@id> mentions resolve to the username.
function expandContent(d) {
    let text = String((d && d.content) || "");
    const mentions = {};
    for (const m of (d && d.mentions) || []) {
        if (m && m.id) mentions[String(m.id)] = m.global_name || m.username || "member";
    }
    text = text.replace(/<@!?(\d+)>/g, (all, id) => "@" + (mentions[id] || "member"));
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        (all, label, url) => (label.trim() === url ? url : label.trim() + " (" + url + ")"));
    text = text.replace(/<(https?:\/\/[^>\s]+)>/g, "$1");
    return text.trim();
}

// Embeds: title/link/description/fields as text lines; embed
// image/thumbnail become photo candidates. Video embeds stay links.
function embedParts(d) {
    const lines = [];
    const images = [];
    for (const e of (d && d.embeds) || []) {
        if (!e || typeof e !== "object") continue;
        const title = String(e.title || "").trim();
        const url = String(e.url || "").trim();
        if (title && url) lines.push("🔗 " + title + " — " + url);
        else if (url) lines.push("🔗 " + url);
        else if (title) lines.push("🔗 " + title);
        const desc = String(e.description || "").trim();
        if (desc) lines.push(desc.slice(0, 500));
        for (const f of (e.fields || []).slice(0, 5)) {
            if (f && (f.name || f.value)) lines.push(String(f.name || "") + ": " + String(f.value || "").slice(0, 200));
        }
        const img = (e.image && e.image.url) || (e.thumbnail && e.thumbnail.url) || "";
        if (img) images.push(String(img));
        if (e.video && e.video.url && String(e.video.url) !== url) lines.push("🎬 " + String(e.video.url));
    }
    return { lines, images };
}

function attachmentKind(att) {
    const mime = String((att && att.content_type) || "").toLowerCase();
    const name = String((att && att.filename) || "").toLowerCase();
    if (mime === "image/gif" || /\.gif$/.test(name)) return "gif";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return (att && att.waveform) ? "voice" : "audio";
    if (/\.(png|jpe?g|webp)$/.test(name)) return "image";
    if (/\.(mp4|mov|webm|mkv)$/.test(name)) return "video";
    if (/\.(mp3|ogg|opus|m4a|wav)$/.test(name)) return "audio";
    return "document";
}

// Download to a temp file with a hard size cap, read it back, and
// always clean the temp file up. Throws on HTTP error / over cap.
async function downloadToBuffer(url, capBytes) {
    const res = await fetch(url, {
        headers: { "User-Agent": "DiscordBot (gay-bridge, 1.0)" },
        signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error("download HTTP " + res.status);
    const declared = Number(res.headers && res.headers.get && res.headers.get("content-length")) || 0;
    if (declared > capBytes) throw new Error("file too large (" + declared + " bytes)");
    const chunks = [];
    let total = 0;
    if (res.body && typeof res.body.getReader === "function") {
        const reader = res.body.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > capBytes) {
                try { await reader.cancel(); } catch (e) {}
                throw new Error("file too large (over " + capBytes + " bytes)");
            }
            chunks.push(Buffer.from(value));
        }
    } else {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > capBytes) throw new Error("file too large (" + buf.length + " bytes)");
        chunks.push(buf);
    }
    const tmp = path.join(os.tmpdir(), "dc-relay-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8));
    try {
        fs.writeFileSync(tmp, Buffer.concat(chunks));
        return fs.readFileSync(tmp);
    } finally {
        try { fs.unlinkSync(tmp); } catch (e) {}
    }
}

function relayGapMs() {
    const v = Number(process.env.DISCORD_RELAY_GAP_MS);
    return Number.isFinite(v) && v >= 0 ? v : 2000;
}

// One paced, capped WhatsApp send. Returns false when the hourly
// cap is hit (message dropped, logged — never queued unbounded).
async function sendRelay(payload) {
    if (!sockRef || !MAIN_GROUP_JID()) return false;
    const now = Date.now();
    relayTimes = relayTimes.filter((t) => now - t < 3600000);
    if (relayTimes.length >= RELAY_CAP_PER_HOUR) {
        console.log("[discordBridge] relay cap reached (" + RELAY_CAP_PER_HOUR + "/hour), dropped one");
        return false;
    }
    const wait = Math.max(0, relayGapMs() - (now - lastRelayAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastRelayAt = Date.now();
    relayTimes.push(lastRelayAt);
    await sockRef.sendMessage(MAIN_GROUP_JID(), payload);
    return true;
}

async function sendMediaRelay(head, caption, kind, buffer, att) {
    const cap = caption ? head + ": " + caption.slice(0, 900) : head;
    const mime = String((att && att.content_type) || "");
    const fileName = String((att && att.filename) || "file");
    try {
        if (kind === "image") {
            return await sendRelay({ image: buffer, caption: cap });
        } else if (kind === "video") {
            return await sendRelay({ video: buffer, caption: cap });
        } else if (kind === "voice") {
            if (!(await sendRelay({ text: cap }))) return false;
            return await sendRelay({ audio: buffer, ptt: true, mimetype: mime || "audio/ogg; codecs=opus" });
        } else if (kind === "audio") {
            if (!(await sendRelay({ text: cap }))) return false;
            return await sendRelay({ audio: buffer, mimetype: mime || "audio/mpeg" });
        }
        // gif + everything else: document keeps the original file
        // (WhatsApp cannot play a raw .gif as video without transcode).
        return await sendRelay({
            document: buffer, fileName,
            mimetype: mime || "application/octet-stream", caption: cap,
        });
    } catch (e) {
        console.error("[discordBridge] media relay send failed (" + kind + "):", e.message);
        try {
            await sendRelay({ text: head + ": sent a " + kind + " that could not be relayed to WhatsApp." });
        } catch (e2) {}
        return false;
    }
}

async function relaySticker(head, caption, sticker) {
    // format_type: 1 PNG, 2 APNG, 3 Lottie, 4 GIF.
    const fmt = Number(sticker && sticker.format_type) || 1;
    const name = String((sticker && sticker.name) || "sticker");
    const cap = caption ? head + ": " + caption.slice(0, 900) : head;
    if (fmt === 3) {
        return sendRelay({ text: head + ": sent a sticker (" + name + ") that cannot be shown on WhatsApp (Discord lottie sticker)." + (caption ? " — " + caption.slice(0, 900) : "") });
    }
    const ext = fmt === 4 ? "gif" : "png";
    const url = "https://media.discordapp.net/stickers/" + String(sticker.id) + "." + ext;
    let buffer;
    try {
        buffer = await downloadToBuffer(url, MEDIA_CAP_BYTES);
    } catch (e) {
        console.error("[discordBridge] sticker download failed:", e.message);
        return sendRelay({ text: head + ": sent a sticker (" + name + ") that could not be downloaded from Discord." });
    }
    if (fmt === 4) {
        return sendMediaRelay(head, caption, "gif", buffer, { filename: name + ".gif", content_type: "image/gif" });
    }
    // PNG/APNG -> WhatsApp WebP sticker via the existing converter;
    // any failure falls back to sending it as a photo.
    let webp = null;
    try {
        const { imageToSticker } = require("./sticker");
        webp = await imageToSticker(buffer);
    } catch (e) { webp = null; }
    try {
        if (webp) {
            if (!(await sendRelay({ text: cap }))) return false;
            return await sendRelay({ sticker: webp });
        }
        return await sendRelay({ image: buffer, caption: cap });
    } catch (e) {
        console.error("[discordBridge] sticker relay send failed:", e.message);
        try { await sendRelay({ text: head + ": sent a sticker that could not be relayed to WhatsApp." }); } catch (e2) {}
        return false;
    }
}

async function relayToWhatsAppInner(d) {
    const ch = channelCache;
    const name = (d.member && d.member.nick) || (d.author && (d.author.global_name || d.author.username)) || "Discord";
    const head = "🎮 Discord [" + ((ch && ch.name) || "channel") + "] " + name;
    const content = expandContent(d);
    const embeds = embedParts(d);
    const attachments = Array.isArray(d.attachments) ? d.attachments : [];
    const stickers = Array.isArray(d.sticker_items) ? d.sticker_items : [];

    // Text body = message content + embed lines, translated as one.
    let textBody = [content].concat(embeds.lines).filter(Boolean).join("\n");
    if (textBody) textBody = await translateForRelay(textBody.slice(0, 1500));

    let captionUsed = false;
    const nextCaption = () => {
        if (captionUsed) return "";
        captionUsed = true;
        return textBody;
    };

    for (const att of attachments.slice(0, 10)) {
        const kind = attachmentKind(att);
        const size = Number(att && att.size) || 0;
        const fileName = String((att && att.filename) || "file");
        if (size > MEDIA_CAP_BYTES) {
            const mb = (size / (1024 * 1024)).toFixed(1);
            const cap = nextCaption();
            await sendRelay({
                text: head + ": sent a " + kind + " (" + fileName + ", " + mb + " MB) that is too large to relay to WhatsApp (16 MB limit)." +
                    (att.url ? "\n" + String(att.url) : "") + (cap ? "\n" + cap : ""),
            });
            continue;
        }
        let buffer;
        try {
            buffer = await downloadToBuffer(String(att.url), MEDIA_CAP_BYTES);
        } catch (e) {
            console.error("[discordBridge] attachment download failed (" + kind + "):", e.message);
            const cap = nextCaption();
            await sendRelay({
                text: head + ": sent a " + kind + " (" + fileName + ") that could not be downloaded from Discord." +
                    (att.url ? "\n" + String(att.url) : "") + (cap ? "\n" + cap : ""),
            });
            continue;
        }
        await sendMediaRelay(head, nextCaption(), kind, buffer, att);
        console.log("[discordBridge] Discord -> WA relayed " + kind + " (" + buffer.length + " bytes)");
    }

    for (const sticker of stickers.slice(0, 5)) {
        await relaySticker(head, nextCaption(), sticker);
    }

    // Embed images with no attachment: relay as photos (deduped
    // against URLs already in the text body).
    for (const imgUrl of embeds.images.slice(0, 4)) {
        if (textBody.includes(imgUrl)) continue;
        let buffer;
        try {
            buffer = await downloadToBuffer(imgUrl, MEDIA_CAP_BYTES);
        } catch (e) {
            await sendRelay({ text: head + ": shared an image that could not be downloaded from Discord.\n" + imgUrl });
            captionUsed = true;
            continue;
        }
        await sendMediaRelay(head, nextCaption(), "image", buffer, { filename: "embed-image", content_type: "image/jpeg" });
    }

    if (!captionUsed && textBody) {
        const sentOk = await sendRelay({ text: head + ": " + textBody.slice(0, 1500) });
        if (sentOk) console.log("[discordBridge] Discord -> WA relayed (" + textBody.length + " chars)");
    }
}

function relayToWhatsApp(d) {
    // Loop guard: never relay bot-authored messages (TrustMeBro's
    // own .d posts come back through the gateway as bot messages).
    if (!sockRef || !d || (d.author && d.author.bot)) return Promise.resolve(false);
    if (botUserId && d.author && String(d.author.id) === String(botUserId)) return Promise.resolve(false);
    const ch = channelCache;
    if (!ch || String(d.channel_id) !== String(ch.id)) return Promise.resolve(false);
    const hasBody = Boolean(String(d.content || "").trim());
    const hasMedia = (Array.isArray(d.attachments) && d.attachments.length > 0)
        || (Array.isArray(d.sticker_items) && d.sticker_items.length > 0)
        || (Array.isArray(d.embeds) && d.embeds.length > 0);
    if (!hasBody && !hasMedia) return Promise.resolve(false);
    // Duplicate guard: gateway replays / reconnects must not re-relay.
    const mid = d.id ? String(d.id) : "";
    if (mid) {
        if (seenMessageIds.has(mid)) return Promise.resolve(false);
        seenMessageIds.add(mid);
        if (seenMessageIds.size > 500) seenMessageIds.clear(), seenMessageIds.add(mid);
    }
    // Serialize relays so pacing/cap accounting stays exact.
    relayChain = relayChain.then(() => relayToWhatsAppInner(d)).catch((e) => {
        console.error("[discordBridge] relay failed:", e.message);
    });
    return relayChain.then(() => true);
}

function connectGateway() {
    if (!configured() || typeof WebSocket === "undefined") return;
    try { ws = new WebSocket("wss://gateway.d.gg/?v=10&encoding=json"); }
    catch (e) { console.error("[discordBridge] gateway failed:", e.message); return; }
    ws.onmessage = (ev) => {
        let p; try { p = JSON.parse(ev.data); } catch (e) { return; }
        if (p.s) seq = p.s;
        if (p.op === 10) { // Hello
            const interval = p.d.heartbeat_interval;
            clearInterval(heartbeat);
            heartbeat = setInterval(() => { try { ws.send(JSON.stringify({ op: 1, d: seq })); } catch (e) {} }, interval);
            ws.send(JSON.stringify({ op: 2, d: { token: authHeader().replace(/^Bot\s+/i, ""), intents: 33280, properties: { os: "linux", browser: "gay", device: "gay" } } }));
        } else if (p.op === 0 && p.t === "READY") {
            reconnects = 0; gatewayReady = true; botUsername = (p.d.user && p.d.user.username) || "";
            botUserId = (p.d.user && p.d.user.id) ? String(p.d.user.id) : "";
            console.log("[discordBridge] gateway ready as " + ((p.d.user && p.d.user.username) || "bot"));
            discoverChannel().then((ch) => console.log("[discordBridge] channel #" + ch.name + " (" + ch.guild + ")")).catch((e) => console.error("[discordBridge] channel:", e.message));
        } else if (p.op === 0 && p.t === "MESSAGE_CREATE") {
            relayToWhatsApp(p.d).catch((e) => console.error("[discordBridge] relay failed:", e.message));
        } else if (p.op === 7 || p.op === 9) {
            try { ws.close(); } catch (e) {}
        }
    };
    ws.onclose = (ev) => {
        gatewayReady = false;
        clearInterval(heartbeat);
        if (ev && (ev.code === 4004 || ev.code === 4013 || ev.code === 4014)) {
            console.error("[discordBridge] gateway closed code " + ev.code + " (auth/intents) — not retrying. Enable Message Content intent in Discord developer portal.");
            return;
        }
        reconnects++;
        const delay = Math.min(60000, 5000 * reconnects);
        setTimeout(connectGateway, delay).unref?.();
    };
    ws.onerror = () => {};
}

function startDiscordBridge(sock) {
    sockRef = sock;
    if (started) return;
    started = true;
    if (!configured()) { console.log("[discordBridge] DISCORD_TOKEN not set — bridge idle, .d will explain."); return; }
    connectGateway();
}

function status() {
    return {
        configured: configured(),
        connected: gatewayReady,
        username: botUsername,
        channel: channelCache ? { name: channelCache.name, guild: channelCache.guild || "" } : (loadSavedChannel() ? { name: loadSavedChannel().name, guild: loadSavedChannel().guild || "" } : null),
    };
}

module.exports = {
    startDiscordBridge, status, sendToDiscord, discoverChannel, listChannels, setChannel, configured, relayToWhatsApp,
    // Test hooks (not part of the bridge contract).
    _setSock: (s) => { sockRef = s; },
    _setChannel: (c) => { channelCache = c; },
    _setBotUserId: (id) => { botUserId = id ? String(id) : ""; },
    _setAutoTranslateLoader: (fn) => { autoTranslateLoader = fn || null; autoTranslateModule = null; },
    _translateForRelay: translateForRelay,
    _expandContent: expandContent,
    _resetRelayState: () => { seenMessageIds.clear(); relayTimes = []; lastRelayAt = 0; },
    _seedRelayTimes: (arr) => { relayTimes = arr.slice(); },
};
