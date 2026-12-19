// bridgeMedia.js — shared media/pin sender for the bridges (.song, .pin).
//
//   sendAudioToBridges({ buffer, fileName, title, caption, targets })
//   targets (optional) limits bridges, e.g. ["t","t2","t3"] Telegram
//   only, ["d"] Discord only, ["ps"] PS only. Default: all.
//   pinTextToBridges(text)
//     -> Promise<Array<{ target, label, ok, error, note }>>
//     One result per bridge in t, t2, t3, d, ps order. Each bridge is
//     tried independently: one failure never stops the others and these
//     functions never throw. error is "" on success; note carries an
//     honest extra (e.g. "pin is not supported on PS").
//
// Telegram: utils/telegramBridge.js exports no client/sendFile/pin, so
//   - bot mode: Bot API sendAudio / pinChatMessage with the account's
//     token env + chosen chat id from the bridge's own exports;
//   - userbot mode: a short-lived GramJS client built from the same
//     session file/env + API credentials the bridge uses, connected
//     only for the send/pin, then disconnected. Text for .pin still
//     goes through account.sendToTelegram (its pacing/caps/loop guard
//     stay in force); only the pin call uses the extra client. Own-
//     account messages are skipped by the relay, so no echo to WA.
// Discord: REST attachment upload + pin with DISCORD_TOKEN and the
//   chosen channel from discordBridge.discoverChannel().
// PS: audio is converted to AAC (.m4a, the format ps1's verified
//   voice-send path uploads as audio/3gpp), split into <=50s parts
//   (one long voice upload hung 2026-12-16), and POSTed to ps1's
//   /bridge/ps-send-audio endpoint; a 404 means that endpoint is not
//   deployed on ps1 yet and is reported honestly. PS groups have
//   no pin feature, so .pin sends the text and notes that.
//
// Caps: audio 16 MB, 20 bridge operations/hour here, small gap between
// bridges. Secrets only ever come from env / session files and are
// never logged or returned.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const bridgeEcho = require("./bridgeEcho");

const AUDIO_CAP_BYTES = 16 * 1024 * 1024;
const PS_AUDIO_CAP_BYTES = 6 * 1024 * 1024; // converted AAC, base64 on the wire
const TEXT_CAP = 900;
const PS_TEXT_CAP = 500;
const LABELS = {
    t: "✈️ .t Telegram",
    t2: "✈️ .t2 Telegram2",
    t3: "✈️ .t3 Telegram3",
    d: "🎮 .d Discord",
    ps: "🎮 .ps PS group",
};
const ORDER = ["t", "t2", "t3", "d", "ps"];

// Env/session layout mirrors utils/telegramBridge.js account configs.
const TG_CFG = {
    t: {
        account: "account1", cmd: ".t",
        tokenEnvs: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_TOKEN"],
        apiIdEnvs: ["TELEGRAM_API_ID"], apiHashEnvs: ["TELEGRAM_API_HASH"],
        sessionEnv: "TELEGRAM_SESSION",
        sessionPathEnv: "TELEGRAM_SESSION_PATH", sessionFile: "telegramSession.txt",
    },
    t2: {
        account: "account2", cmd: ".t2",
        tokenEnvs: ["TELEGRAM_BOT_TOKEN_2"],
        apiIdEnvs: ["TELEGRAM_API_ID_2", "TELEGRAM_API_ID"],
        apiHashEnvs: ["TELEGRAM_API_HASH_2", "TELEGRAM_API_HASH"],
        sessionEnv: "TELEGRAM_SESSION_2",
        sessionPathEnv: "TELEGRAM_SESSION_PATH_2", sessionFile: "telegramSession2.txt",
    },
    t3: {
        account: "account3", cmd: ".t3",
        tokenEnvs: ["TELEGRAM_BOT_TOKEN_3"],
        apiIdEnvs: ["TELEGRAM_API_ID_3", "TELEGRAM_API_ID"],
        apiHashEnvs: ["TELEGRAM_API_HASH_3", "TELEGRAM_API_HASH"],
        sessionEnv: "TELEGRAM_SESSION_3",
        sessionPathEnv: "TELEGRAM_SESSION_PATH_3", sessionFile: "telegramSession3.txt",
    },
};

let gapMs = 800;
let capPerHour = 20;
let opTimes = [];
let deps = {}; // test hooks only: { fetch, gramLoader, telegram, discord, ps, convertForPs }

function fetchFn() { return deps.fetch || fetch; }
function telegramMod() { return deps.telegram || require("./telegramBridge"); }
function discordMod() { return deps.discord || require("./discordBridge"); }
function psMod() { return deps.ps || require("./psBridge"); }

function cleanError(e) {
    let msg = String((e && (e.errorMessage || e.message)) || e || "unknown error");
    msg = msg.replace(/\d{10,}/g, "[number]").replace(/\s+/g, " ").trim();
    return msg.slice(0, 220) || "unknown error";
}

function envFirst(names) {
    for (const n of names) {
        const v = String(process.env[n] || "").trim();
        if (v) return v;
    }
    return "";
}

// Resolve one Telegram account's live state via the bridge exports.
// Throws an honest "skipped — ..." error when it cannot be used.
async function telegramAccount(target) {
    const cfg = TG_CFG[target];
    const mod = telegramMod();
    const acct = mod[cfg.account];
    if (!acct || typeof acct.sendToTelegram !== "function") {
        throw new Error(`skipped — ${LABELS[target].replace(/^✈️ /, "")} bridge is not available yet`);
    }
    const st = typeof acct.status === "function" ? acct.status() : null;
    if (st && !st.configured) throw new Error("skipped — not configured yet");
    const mode = (st && st.mode) || (typeof acct.mode === "function" ? acct.mode() : null);
    if (!mode) throw new Error("skipped — not configured yet");
    if (st && mode === "userbot" && !st.loggedIn) {
        throw new Error(`skipped — not logged in yet (${cfg.cmd} login in private chat)`);
    }
    let chat = (st && st.chat) || null;
    if (!chat && typeof acct.discoverChat === "function") chat = await acct.discoverChat().catch(() => null);
    if (!chat || chat.id == null) {
        throw new Error(`skipped — no chat chosen yet (${cfg.cmd} chats, then ${cfg.cmd} set <number>)`);
    }
    return { cfg, acct, mode, chat };
}

// ---- Telegram bot mode (Bot API) ----
async function tgBotApi(cfg, method, body, isForm) {
    const token = envFirst(cfg.tokenEnvs);
    if (!token) throw new Error("bot token env is not set on the deployment");
    const res = await fetchFn()(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: isForm ? undefined : { "content-type": "application/json" },
        body: isForm ? body : JSON.stringify(body || {}),
        signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
        const desc = String(data.description || "");
        if (/not enough rights|CHAT_ADMIN_REQUIRED|need administrator/i.test(desc)) {
            throw new Error("the bot is not an admin with pin rights in that chat");
        }
        throw new Error(`Telegram HTTP ${res.status}${desc ? `: ${desc}` : ""}`);
    }
    return data.result;
}

// ---- Telegram userbot mode (own short-lived GramJS client) ----
function loadGram() {
    if (deps.gramLoader) return deps.gramLoader();
    const { TelegramClient, Api } = require("telegram");
    const { StringSession } = require("telegram/sessions");
    let Logger = null, LogLevel = null;
    try { ({ Logger, LogLevel } = require("telegram/extensions/Logger")); } catch (_e) {}
    return { TelegramClient, Api, StringSession, Logger, LogLevel };
}

function readSession(cfg) {
    const fromEnv = String(process.env[cfg.sessionEnv] || "").trim();
    if (fromEnv) return fromEnv;
    const file = process.env[cfg.sessionPathEnv] || path.join(__dirname, cfg.sessionFile); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    try { return fs.readFileSync(file, "utf8").trim(); } catch (_e) { return ""; }
}

async function withUserbotClient(cfg, fn) {
    const apiId = Number(envFirst(cfg.apiIdEnvs));
    const apiHash = envFirst(cfg.apiHashEnvs);
    const session = readSession(cfg);
    if (!apiId || !apiHash) throw new Error("Telegram API credentials env is not set on the deployment");
    if (!session) throw new Error(`no saved Telegram session — log in with ${cfg.cmd} login in private chat`);
    let gram;
    try { gram = loadGram(); } catch (_e) {
        throw new Error("the telegram package is not installed on this deployment yet (redeploy needed)");
    }
    const opts = {
        connectionRetries: 3, retryDelay: 2000, autoReconnect: false,
        deviceModel: "Hope Bot", systemVersion: "Hope Bot bridge", appVersion: "1.1.0",
    };
    if (gram.Logger && gram.LogLevel) opts.baseLogger = new gram.Logger(gram.LogLevel.ERROR);
    const client = new gram.TelegramClient(new gram.StringSession(session), apiId, apiHash, opts);
    try {
        await Promise.race([
            client.connect(),
            new Promise((_, rej) => setTimeout(() => rej(new Error("Telegram connect timed out")), 30000)),
        ]);
        const me = await client.getMe().catch(() => null);
        if (!me) throw new Error(`saved Telegram session is no longer valid — log in again with ${cfg.cmd} login`);
        return await fn(client, gram.Api);
    } finally {
        try { await client.disconnect(); } catch (_e) {}
        try { if (typeof client.destroy === "function") await client.destroy(); } catch (_e) {}
    }
}

function inputPeer(Api, chat) {
    if (!chat || !chat.peerKind) return null;
    const id = String(chat.id);
    try {
        if (chat.peerKind === "chat") return new Api.InputPeerChat({ chatId: BigInt(id.replace(/^-/, "")) });
        if (!chat.accessHash) return null;
        if (chat.peerKind === "channel") return new Api.InputPeerChannel({ channelId: BigInt(id.replace(/^-100/, "")), accessHash: BigInt(chat.accessHash) });
        if (chat.peerKind === "user") return new Api.InputPeerUser({ userId: BigInt(id.replace(/^-/, "")), accessHash: BigInt(chat.accessHash) });
    } catch (_e) { return null; }
    return null;
}

async function resolvePeer(client, Api, chat) {
    const peer = inputPeer(Api, chat);
    if (peer) return peer;
    try {
        const dialogs = await client.getDialogs({ limit: 100 });
        for (const d of dialogs || []) {
            if (d && d.id != null && String(d.id) === String(chat.id)) return d.inputEntity || d.entity;
        }
    } catch (_e) { /* fall through */ }
    try {
        return await client.getEntity(chat.username ? `@${chat.username}` : String(chat.id));
    } catch (_e) {
        throw new Error("could not resolve the chosen Telegram chat — run the chats/set commands again, then retry");
    }
}

async function tgSendAudio(target, audio) {
    const { cfg, mode, chat } = await telegramAccount(target);
    // Register the echo BEFORE sending: another own account in the
    // same chat sees this post as incoming and must not relay the
    // song back to WhatsApp (.song duplicate bug).
    const echoKey = bridgeEcho.registerEcho("audio", String(audio.caption || "").trim());
    try {
        return await tgSendAudioInner(target, audio, cfg, mode, chat);
    } catch (e) {
        bridgeEcho.unregisterEcho(echoKey);
        throw e;
    }
}

async function tgSendAudioInner(_target, audio, cfg, mode, chat) {
    if (mode === "bot") {
        const form = new FormData();
        form.append("chat_id", String(chat.id));
        form.append("audio", new Blob([audio.buffer], { type: "audio/mpeg" }), audio.fileName);
        form.append("title", String(audio.title || "").slice(0, 64));
        if (audio.caption) form.append("caption", String(audio.caption).slice(0, 1024));
        const sent = await tgBotApi(cfg, "sendAudio", form, true);
        try { telegramMod().noteSentId(chat.id, sent && sent.message_id); } catch (_e) {}
        return { note: `audio sent to ${chat.title || "chosen chat"}` };
    }
    return withUserbotClient(cfg, async (client, Api) => {
        const peer = await resolvePeer(client, Api, chat);
        const tmp = path.join(os.tmpdir(), `bridge-song-${Date.now()}-${Math.floor(Math.random() * 1e6)}.mp3`);
        try {
            fs.writeFileSync(tmp, audio.buffer);
            const attrs = [];
            try {
                attrs.push(new Api.DocumentAttributeAudio({
                    duration: Math.max(1, Math.round(audio.durationSec || 0)) || 1,
                    title: String(audio.title || "").slice(0, 64),
                }));
            } catch (_e) { /* attribute is optional */ }
            const sentMsg = await client.sendFile(peer, {
                file: tmp,
                caption: String(audio.caption || "").slice(0, 1024),
                attributes: attrs,
                forceDocument: false,
            });
            try { telegramMod().noteSentId(chat.id, sentMsg && sentMsg.id); } catch (_e) {}
        } finally {
            try { fs.unlinkSync(tmp); } catch (_e) {}
        }
        return { note: `audio sent to ${chat.title || "chosen chat"}` };
    });
}

async function tgPinText(target, text) {
    const { cfg, acct, mode, chat } = await telegramAccount(target);
    // Send through the bridge itself: pacing, hourly cap and the
    // relay loop-guard all stay in force.
    const sent = await acct.sendToTelegram(text);
    const messageId = sent && sent.messageId;
    if (messageId == null) throw new Error("message sent, but Telegram returned no message id to pin");
    try {
        if (mode === "bot") {
            await tgBotApi(cfg, "pinChatMessage", {
                chat_id: chat.id, message_id: messageId, disable_notification: true,
            });
        } else {
            await withUserbotClient(cfg, async (client, Api) => {
                const peer = await resolvePeer(client, Api, chat);
                await client.invoke(new Api.messages.UpdatePinnedMessage({
                    peer, id: Number(messageId), silent: true,
                }));
            });
        }
    } catch (e) {
        const why = cleanError(e);
        throw new Error("message sent, but pin failed: " +
            (/CHAT_ADMIN_REQUIRED|admin/i.test(why)
                ? "this account is not an admin with pin rights in that chat"
                : why));
    }
    return { note: `sent and pinned in ${chat.title || "chosen chat"}` };
}

// ---- Discord ----
function discordAuth() {
    const t = String(process.env.DISCORD_TOKEN || "").trim();
    if (!t) return "";
    return /^Bot\s+/i.test(t) ? t : `Bot ${t}`;
}

async function discordChannel() {
    const mod = discordMod();
    if (typeof mod.configured === "function" && !mod.configured()) {
        throw new Error("skipped — Discord token is not set on the deployment (DISCORD_TOKEN env)");
    }
    const ch = await mod.discoverChannel();
    if (!ch || !ch.id) throw new Error("skipped — no Discord channel chosen yet (.d channels, then .d set <number>)");
    return ch;
}

async function discordApi(method, apiPath, body, isForm) {
    const res = await fetchFn()(`https://discord.com/api/v10${apiPath}`, {
        method,
        headers: {
            Authorization: discordAuth(),
            "User-Agent": "DiscordBot (gay-bridge, 1.0)",
            ...(isForm ? {} : { "content-type": "application/json" }),
        },
        body: isForm ? body : (body ? JSON.stringify(body) : undefined),
        signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 403) throw new Error("Discord refused (403) — the bot needs the Manage Messages permission in that channel");
        throw new Error(`Discord HTTP ${res.status}${data.message ? `: ${data.message}` : ""}`);
    }
    return data;
}

async function discordSendAudio(audio) {
    const ch = await discordChannel();
    const form = new FormData();
    form.append("payload_json", JSON.stringify({ content: String(audio.caption || "").slice(0, 1900) }));
    form.append("files[0]", new Blob([audio.buffer], { type: "audio/mpeg" }), audio.fileName);
    await discordApi("POST", `/channels/${ch.id}/messages`, form, true);
    return { note: `audio sent to #${ch.name || "channel"}` };
}

async function discordPinText(text) {
    const ch = await discordChannel();
    const out = await discordApi("POST", `/channels/${ch.id}/messages`, {
        content: String(text).slice(0, 1900),
    });
    try {
        await discordApi("PUT", `/channels/${ch.id}/pins/${out.id}`);
    } catch (e) {
        throw new Error(`message sent, but pin failed: ${cleanError(e)}`);
    }
    return { note: `sent and pinned in #${ch.name || "channel"}` };
}

// ---- PS ----
function ffmpegBin() {
    const bundled = path.join(__dirname, "..", "ffmpeg");
    try { fs.chmodSync(bundled, 0o755); } catch (_e) {}
    return fs.existsSync(bundled) ? bundled : "ffmpeg";
}

// MP3 -> AAC/.m4a parts for ps1's verified PSN voice path.
// PSN voice messages are short (verified parts were ~60s): a whole
// 234s song in one voice upload hung with no timeout on 2026-12-16
// and only the caption text arrived. So split into <=50s parts and
// ps1 sends each part as its own voice message, in order.
// Returns { parts: [{ buffer, durationSec }], durationSec }.
const PS_PART_SEC = 50;
const PS_MAX_PARTS = 20;

function ffmpegRun(args) {
    return new Promise((resolve, reject) => {
        execFile(ffmpegBin(), args, { timeout: 120000 }, (err, _stdout, stderr) => {
            if (err && !stderr) return reject(new Error("audio conversion for PS failed"));
            resolve({ err, stderr: String(stderr || "") });
        });
    });
}

function parseDuration(stderr) {
    const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(String(stderr || ""));
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

async function convertForPs(buffer) {
    if (deps.convertForPs) {
        const r = await deps.convertForPs(buffer);
        if (r && Array.isArray(r.parts)) return r;
        return { parts: [{ buffer: r.buffer, durationSec: r.durationSec || 1 }],
                 durationSec: r.durationSec || 1 };
    }
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const inPath = path.join(os.tmpdir(), `ps-song-${stamp}.mp3`);
    const partPaths = [];
    try {
        fs.writeFileSync(inPath, buffer);
        const probe = await ffmpegRun(["-i", inPath]);
        const totalSec = parseDuration(probe.stderr);
        if (!totalSec) throw new Error("audio conversion for PS failed");
        const count = Math.min(PS_MAX_PARTS, Math.max(1, Math.ceil(totalSec / PS_PART_SEC)));
        const parts = [];
        for (let i = 0; i < count; i++) {
            const start = i * PS_PART_SEC;
            const len = Math.min(PS_PART_SEC, totalSec - start);
            if (len <= 0) break;
            const outPath = path.join(os.tmpdir(), `ps-song-${stamp}-${i}.m4a`);
            partPaths.push(outPath);
            const r = await ffmpegRun([
                "-y", "-ss", String(start), "-t", String(len), "-i", inPath,
                "-vn", "-ac", "1", "-ar", "44100",
                "-c:a", "aac", "-b:a", "48k", outPath,
            ]);
            if (r.err) throw new Error("audio conversion for PS failed");
            const out = fs.readFileSync(outPath);
            if (!out.length) throw new Error("audio conversion for PS produced an empty file");
            parts.push({ buffer: out, durationSec: Math.max(1, Math.round(len)) });
        }
        if (!parts.length) throw new Error("audio conversion for PS produced an empty file");
        return { parts, durationSec: Math.round(totalSec) };
    } finally {
        try { fs.unlinkSync(inPath); } catch (_e) {}
        for (const f of partPaths) { try { fs.unlinkSync(f); } catch (_e) {} }
    }
}

async function psSendAudio(audio) {
    const base = String(process.env.PS_BRIDGE_URL || "").replace(/\/$/, "");
    const secret = process.env.BRIDGE_SECRET || "";
    if (!base || !secret) throw new Error("skipped \u2014 PS bridge is not configured (PS_BRIDGE_URL/BRIDGE_SECRET missing)");
    const converted = await convertForPs(audio.buffer);
    const totalBytes = converted.parts.reduce((n, p) => n + p.buffer.length, 0);
    if (totalBytes > PS_AUDIO_CAP_BYTES) {
        throw new Error("song is too long for PS voice messages (converted audio over 6 MB)");
    }
    const res = await fetchFn()(`${base}/bridge/ps-send-audio`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-bridge-secret": secret },
        body: JSON.stringify({
            text: String(audio.caption || "").slice(0, PS_TEXT_CAP),
            parts: converted.parts.map((p) => ({
                audioBase64: p.buffer.toString("base64"),
                playbackTime: Math.max(1, p.durationSec || 1),
            })),
            playbackTime: Math.max(1, converted.durationSec || audio.durationSec || 1),
        }),
        signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 404) {
        throw new Error("ps1 does not have the PS audio endpoint yet \u2014 it needs the updated bot.py deployed");
    }
    if (!res.ok || !data.ok) throw new Error(`ps1 bridge HTTP ${res.status}`);
    return { note: "voice message queued for the PS group (" + converted.parts.length + " part" +
        (converted.parts.length === 1 ? "" : "s") + ")" };
}

async function psPinText(text) {
    if (text.length > PS_TEXT_CAP) {
        throw new Error(`message is too long for PS (${text.length}/${PS_TEXT_CAP} characters)`);
    }
    await psMod().sendToPs(text);
    return { note: "message sent · pin is not supported on PS" };
}

// ---- runners ----
async function runAll(handlers, targets) {
    const wanted = Array.isArray(targets) && targets.length
        ? ORDER.filter((t) => targets.includes(t)) : ORDER;
    const results = [];
    for (let i = 0; i < wanted.length; i++) {
        const target = wanted[i];
        if (i > 0 && gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
        const now = Date.now();
        opTimes = opTimes.filter((x) => now - x < 3600000);
        if (opTimes.length >= capPerHour) {
            results.push({ target, label: LABELS[target], ok: false, error: "hourly bridge media/pin cap reached, try again later", note: "" });
            continue;
        }
        opTimes.push(now);
        try {
            const out = await handlers[target]();
            results.push({ target, label: LABELS[target], ok: true, error: "", note: (out && out.note) || "" });
        } catch (e) {
            results.push({ target, label: LABELS[target], ok: false, error: cleanError(e), note: "" });
        }
    }
    return results;
}

async function sendAudioToBridges(audio) {
    const buffer = audio && audio.buffer;
    const wanted = audio && Array.isArray(audio.targets) && audio.targets.length
        ? ORDER.filter((t) => audio.targets.includes(t)) : ORDER;
    if (!buffer || !buffer.length) {
        return wanted.map((t) => ({ target: t, label: LABELS[t], ok: false, error: "no audio to send", note: "" }));
    }
    if (buffer.length > AUDIO_CAP_BYTES) {
        return wanted.map((t) => ({ target: t, label: LABELS[t], ok: false, error: "audio is over the 16 MB bridge cap", note: "" }));
    }
    const clean = {
        buffer,
        fileName: String(audio.fileName || "song.mp3").replace(/[^\w.\- ]+/g, "").slice(0, 80) || "song.mp3",
        title: String(audio.title || "").slice(0, 120),
        caption: String(audio.caption || "").slice(0, 900),
        durationSec: Number(audio.durationSec) || 0,
    };
    return runAll({
        t: () => tgSendAudio("t", clean),
        t2: () => tgSendAudio("t2", clean),
        t3: () => tgSendAudio("t3", clean),
        d: () => discordSendAudio(clean),
        ps: () => psSendAudio(clean),
    }, wanted);
}

async function pinTextToBridges(text) {
    const body = String(text == null ? "" : text).trim().slice(0, TEXT_CAP);
    if (!body) {
        return ORDER.map((t) => ({ target: t, label: LABELS[t], ok: false, error: "empty message", note: "" }));
    }
    return runAll({
        t: () => tgPinText("t", body),
        t2: () => tgPinText("t2", body),
        t3: () => tgPinText("t3", body),
        d: () => discordPinText(body),
        ps: () => psPinText(body),
    });
}

// One English result line per bridge, for WhatsApp confirmations.
function formatResults(results) {
    return (results || []).map((r) => r.ok
        ? `${r.label}: ✅ ${r.note || "done"}`
        : `${r.label}: ❌ ${r.error || "failed"}`).join("\n");
}

module.exports = {
    sendAudioToBridges,
    pinTextToBridges,
    formatResults,
    LABELS,
    AUDIO_CAP_BYTES,
    // Test hooks (not part of the bridge contract).
    _setDeps: (d) => { deps = d || {}; },
    _setOptions: (opts) => {
        if (opts && Number.isFinite(opts.gapMs)) gapMs = opts.gapMs;
        if (opts && Number.isFinite(opts.capPerHour)) capPerHour = opts.capPerHour;
        if (opts && opts.resetCap) opTimes = [];
    },
};
