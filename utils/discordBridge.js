// discordBridge.js — GAY WhatsApp <-> Discord bridge (same bot).
// WA -> Discord: `.d <message>` posts to the chosen channel.
// Discord -> WA: messages in that channel relay to Syndicate group.
// Token lives ONLY in deployment env: DISCORD_TOKEN. Channel choice:
// owner-set saved choice (utils/discordChannel.json, survives restart)
// > DISCORD_CHANNEL_ID env > auto-discover syndicate/general.
// Never log the token.
const fs = require("fs");
const path = require("path");
const SYNDICATE_JID = process.env.WA_SYNDICATE_JID || "";
const STATE_PATH = process.env.DISCORD_STATE_PATH || path.join(__dirname, "discordChannel.json");
let sockRef = null;
let ws = null, heartbeat = null, seq = null, reconnects = 0, started = false;
let gatewayReady = false, botUsername = "";
let channelCache = null; // {id, name, guild}
let lastSendAt = 0;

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
        const pick = text.find((c) => /syndicate/i.test(c.name)) || text.find((c) => /general/i.test(c.name));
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

async function relayToWhatsApp(d) {
    if (!sockRef || !d || (d.author && d.author.bot)) return;
    const ch = channelCache;
    if (!ch || String(d.channel_id) !== String(ch.id)) return; { const now=Date.now(); global.__dcRelay=(global.__dcRelay||[]).filter(t=>now-t<60000); if(global.__dcRelay.length>=10) return; global.__dcRelay.push(now); }
    const content = String(d.content || "").trim();
    if (!content) return;
    const name = (d.member && d.member.nick) || (d.author && (d.author.global_name || d.author.username)) || "Discord";
    await sockRef.sendMessage(SYNDICATE_JID, { text: "🎮 Discord [" + ((ch && ch.name) || "channel") + "] " + name + ": " + content.slice(0, 1500) });
    console.log("[discordBridge] Discord -> WA relayed (" + content.length + " chars)");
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

module.exports = { startDiscordBridge, status, sendToDiscord, discoverChannel, listChannels, setChannel, configured, relayToWhatsApp, _setSock: (s) => { sockRef = s; }, _setChannel: (c) => { channelCache = c; } };
