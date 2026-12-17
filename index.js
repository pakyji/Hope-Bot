// Suppress libsignal "Closing session" dumps: they flood the small
// log buffer and bury real handler lines (2026-12-13 debug).
const _origInfo = console.info.bind(console);
console.info = (...a) => { if (String(a[0]).includes("Closing session")) return; _origInfo(...a); };
require("dotenv").config();
require("dotenv").config({ path: ".env.extra" });
// Bug audit 2026-12-14: one stray rejection/exception must not kill
// the bot (no handlers existed; Node exits on unhandled rejection).
process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", e && e.message || e));
process.on("uncaughtException", (e) => console.error("[uncaughtException]", e && e.message || e));
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require("@whiskeysockets/baileys");
const fs = require("fs");
const path = require("path");
const pino = require("pino");
const { getGroupSettings } = require("./utils/settings");
const { translateText } = require("./translator"); 
const { runStartupScan } = require("./utils/startup-scanner");
const { sendQawwaliOnce } = require("./utils/qawwali-once");
const { sendContactOnce } = require("./utils/contact-once");
const { maybeAutoReply, getAutoReplyStatus, isAllowedGroup, loadAutoReplyConfig } = require("./autoReply");
const { cleanCommandArgs } = require("./natural");
const { checkDueReminders, extractReelUrl } = require("./tools");
const { tryAutoSticker } = require("./utils/sticker");
const { trackKey, isClearSender, runClear } = require("./utils/clearChat");
const { tryDocSummary } = require("./utils/docSummary");
const { tryVoiceText } = require("./utils/voiceText");
const { tryOcrText } = require("./utils/ocrText");
const { tryAnimatedSticker } = require("./utils/animSticker");
const { tryVoiceReply } = require("./utils/voiceReply");
const { tryAntiViewOnce } = require("./utils/antiViewOnce");
const { initVoiceCalls } = require("./utils/voiceCall");
const { hookAutoJoin } = require("./utils/autojoin");
const { hookAntiDelete } = require("./utils/antiDelete");
const { hookAutoFeatures } = require("./utils/autoFeatures");
const { hookUpdateNotify } = require("./utils/updateNotify");
const { startBridgeServer } = require("./utils/psBridge");
const { startDiscordBridge } = require("./utils/discordBridge");
const { startTelegramBridge } = require("./utils/telegramBridge");
const { startGreetings, handleParticipantsUpdate } = require("./utils/greetings");
const { handleAutoRejoin, checkMembership } = require("./utils/autoRejoin");
const db = require("./db");
// Ban-protection (2026-12-16, 12-agent scan): pacing/cooldown/session guards.
const protectRate = require("./utils/protect-rate");
const protectCooldown = require("./utils/protect-cooldown");
const protectSession = require("./utils/protect-session");
const protectErrors = require("./utils/protect-errors");
const protectContent = require("./utils/protect-content");
const reconnectGuard = protectSession.createReconnectGuard();
let statusViewWindow = [];

// Create the Neon Postgres tables (memory, reminders) when DATABASE_URL
// is set. Runs once at startup; harmless when the tables already exist.
db.initDb().then((ok) => {
    if (ok) console.log("[db] Neon Postgres connected, tables ready.");
}).catch((e) => {
    console.error("[db] Neon init failed, JSON files will be used:", e.message);
});

// ==========================
// 1. CONFIG LOADER (Nested Structure Support)
// ==========================
const configPath = path.join(__dirname, 'config.json');
let config = {
    bot: { prefix: ",", ownerNumber: "", mode: "public" },
    features: { autoReadStatus: true, autoTyping: false, antiSpam: true }
};

if (fs.existsSync(configPath)) {
    try {
        config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (e) {
        console.error("❌ Error reading config.json:", e);
    }
}

const TARGET_PHONE_NUMBER = process.env.OWNER_NUMBER || config.bot?.ownerNumber || "";

// ==========================
// BLOCKED SENDERS (user order 2026-12-06: never reply to these numbers)
// ==========================
// Driven by env var BLOCKED_NUMBERS (comma-separated digits); when unset,
// the default list below applies so the block survives without env config.
// The check runs at the top of messages.upsert, before auto-reply AND
// command dispatch, so a blocked sender gets zero replies anywhere.
const BLOCKED_NUMBERS_DEFAULT = []; // set BLOCKED_NUMBERS env on the deployment

function blockedNumberList() {
    const raw = process.env.BLOCKED_NUMBERS;
    if (raw && raw.trim()) return raw.split(",").map((s) => s.replace(/\D/g, "")).filter(Boolean);
    return BLOCKED_NUMBERS_DEFAULT.slice();
}

// Digits of a JID's user part ("5353333555:12@s.whatsapp.net" -> "5353333555").
function jidDigits(jid) {
    return String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

// Cache: groupJid -> Map(lidOrJidDigits -> phoneDigits). Group participants
// often appear as LIDs with no phone JID on the message itself, so the LID
// has to be resolved via group metadata — same pattern botchat.js uses for
// ADI X (match p.phoneNumber digits).
const blockedLidPhoneCache = new Map(); // groupJid -> {map, at}

// Returns the blocked phone digits that matched, or null. Checks every
// sender-ish field on the message (participant, participantAlt,
// participantPn, remoteJid for DMs), then — for groups — resolves a LID
// participant to its phone number via cached group metadata.
async function blockedSenderDigits(sock, msg, isGroup) {
    const blocked = blockedNumberList();
    if (!blocked.length) return null;
    const key = msg.key || {};
    for (const cand of [key.participant, key.participantAlt, key.participantPn, key.remoteJid]) {
        if (!cand) continue;
        const d = jidDigits(cand);
        if (!d) continue;
        if (blocked.includes(d)) return d;
        // Suffix match only for real phone JIDs — a LID's digits must never
        // match by suffix.
        if (String(cand).toLowerCase().includes("@s.whatsapp.net") && blocked.some((b) => b && d.endsWith(b))) return d;
    }
    if (isGroup && key.participant) {
        try {
            const groupJid = key.remoteJid;
            let entry = blockedLidPhoneCache.get(groupJid);
            let map = entry && Date.now() - entry.at < 3600000 ? entry.map : null;
            if (!map) {
                map = new Map();
                const meta = await sock.groupMetadata(groupJid);
                for (const p of meta.participants || []) {
                    const phone = String(p.phoneNumber || "").replace(/\D/g, "");
                    if (!phone) continue;
                    if (p.id) map.set(jidDigits(p.id), phone);
                    if (p.lid) map.set(jidDigits(p.lid), phone);
                }
                blockedLidPhoneCache.set(groupJid, { map, at: Date.now() });
            }
            const phone = map.get(jidDigits(key.participant));
            if (phone && blocked.some((b) => phone === b || phone.endsWith(b))) return phone;
        } catch (e) {
            // Metadata failure must never break the handler.
        }
    }
    return null;
}

// 2. Commands Loader
const commands = new Map();
const commandFiles = fs.readdirSync(path.join(__dirname, "commands")).filter(file => file.endsWith(".js"));

for (const file of commandFiles) {
    let command;
    try { command = require(`./commands/${file}`); }
    catch (e) { console.error(`❌ Command ${file} failed to load, skipping:`, e.message); continue; }
    if (command.name) {
        commands.set(command.name.toLowerCase(), command);
        console.log(`✅ Loaded command: ${command.name}`);
    }
}
// Hidden aliases (not in menu/help, no extra command files):
// .telegram -> .t, .telegram2 -> .t2, .telegram3 -> .t3, .dis/.discord -> .d (renamed 2026-12-16).
if (commands.has("t")) commands.set("telegram", commands.get("t"));
if (commands.has("t2")) commands.set("telegram2", commands.get("t2"));
if (commands.has("t3")) commands.set("telegram3", commands.get("t3"));
if (commands.has("d")) { commands.set("dis", commands.get("d")); commands.set("discord", commands.get("d")); }
if (commands.has("reminder")) commands.set("remind", commands.get("reminder"));
// Gist-installed plugins (.install/.plugins/.remove, owner only): load any
// previously installed plugins and give the manager the dispatcher Map so
// install/remove hot-load without a restart.
try { require("./utils/pluginManager").loadInstalledPlugins(commands); }
catch (e) { console.error("[plugins] load failed:", e.message); }

async function startBot() {
    const sessionFolder = process.env.SESSION_DIR || config.media?.sessionName || "auth_info";
    // SESSION_ID deploy (Levanter-style): if env SESSION_ID is set and no
    // creds exist yet, materialise creds.json from it so the bot comes
    // alive without a QR scan. Existing creds always win.
    let sessionBrowser = null;
    try {
        if (process.env.SESSION_ID) {
            const { restoreSessionId } = require("./utils/sessionId");
            const r = restoreSessionId(process.env.SESSION_ID, sessionFolder);
            sessionBrowser = r.browser;
            console.log("[session] SESSION_ID " + (r.restored ? "restored (full auth state)" : "already restored, keeping evolved keys"));
        } else {
            try { sessionBrowser = JSON.parse(fs.readFileSync(path.join(sessionFolder, ".session_browser.json"), "utf8")); } catch (e) {}
        }
    } catch (e) { console.error("[session] SESSION_ID restore failed:", e.message); }
    const { state, saveCreds } = await useMultiFileAuthState(sessionFolder);

    const msgRetryCounterCache = new Map();
    const sock = makeWASocket({
        auth: state,
        // Retry receipts for undecryptable messages (view-once DM was
        // arriving as CIPHERTEXT stub, 2026-12-13): without this cache
        // Baileys cannot ask the sender to resend.
        msgRetryCounterCache: {
            get: (k) => msgRetryCounterCache.get(k),
            set: (k, v) => { if (msgRetryCounterCache.size > 500) msgRetryCounterCache.clear(); msgRetryCounterCache.set(k, v); },
            del: (k) => msgRetryCounterCache.delete(k),
        },
        getMessage: async () => undefined,
        logger: pino({ level: "silent" }),
        markOnlineOnConnect: false,
        syncFullHistory: false,
        browser: sessionBrowser || ["Syndicate", "Android", "14"], // SESSION_ID sessions keep pairing identity; live Android session untouched
        // NOTE (2026-12-06): Baileys 6.7.24's fetchLatestBaileysVersion() is broken
        // (its version JSON URL 404s), so it falls back to the stale WA version
        // [2,3000,1043857760], which WhatsApp rejects (socket closes instantly,
        // never reaches "open"). Pin the newer client version that Baileys 7.1.0
        // bundles — same library, just the WA client version. Without this the
        // bot loops "Session found. Logging in directly... / Connection closed."
    });
    hookAutoJoin(sock);
    hookAntiDelete(sock);
    try { hookAutoFeatures(sock); } catch (e) { console.error("[autoFeatures] hook failed:", e.message); }
    try { hookUpdateNotify(sock); } catch (e) {}
    try { startBridgeServer(sock); } catch (e) { console.error("[psBridge] hook failed:", e.message); }
    try { startDiscordBridge(sock); } catch (e) { console.error("[discordBridge] hook failed:", e.message); }
    try { startTelegramBridge(sock); } catch (e) { console.error("[telegramBridge] hook failed:", e.message); }
    try { require("./commands/bschedule").attachSock(sock); } catch (e) { console.error("[bschedule] hook failed:", e.message); }

    // ------------------------------------------------------------------
    // Watchdog: Baileys can leave the socket in a "zombie" state — it
    // looks connected but stops receiving messages, and no "close"
    // event fires. Check the underlying WebSocket every 60s; if it is
    // dead after the connection was open once, reconnect. This is what
    // kept the bot silent until a manual restart.
    // ------------------------------------------------------------------
    let connectionOpened = false;
    let reconnecting = false;
    let reminderTimer = null;
    const startReminderTimer = () => {
        if (reminderTimer) return;
        // Agent reminders: check every 60s and send any that are due.
        reminderTimer = setInterval(() => {
            checkDueReminders(sock, isAllowedGroup, loadAutoReplyConfig()).catch((e) => {
                console.error("[reminders] Check failed:", e.message);
            });
        }, 60 * 1000);
        if (reminderTimer.unref) reminderTimer.unref();
    };
    const stopReminderTimer = () => {
        if (reminderTimer) { clearInterval(reminderTimer); reminderTimer = null; }
    };
    const watchdog = setInterval(() => {
        if (reconnecting) return;
        if (!connectionOpened) return; // still connecting — give it time
        const ws = sock.ws;
        const dead = !ws || (typeof ws.readyState === "number" && (ws.readyState === 2 || ws.readyState === 3));
        if (dead) {
            reconnecting = true;
            clearInterval(watchdog);
            stopReminderTimer();
            console.log("⚠️ Watchdog: WhatsApp socket is dead (no messages arriving) — reconnecting...");
            try { sock.ev.removeAllListeners(); } catch (e) {}
            try { ws && ws.close && ws.close(); } catch (e) {}
            const _wd = reconnectGuard.decide(null); if (_wd.allow) scheduleReconnect(_wd.delayMs);
        }
    }, 60 * 1000);
    // Don't let the watchdog alone keep the process alive.
    if (watchdog.unref) watchdog.unref();

    const originalSendMessage = sock.sendMessage.bind(sock);
    // Serialized send queue (60-agent audit): re-acquire until allowed,
    // min inter-send gap, bounded queue, stale low-priority drop.
    let _sendChain = Promise.resolve(); let _sendQueued = 0; let _lastSendAt = 0;
    const _hourWindow = [];
    sock.sendMessage = (jid, content, options) => {
        if (content && typeof content === 'object' && content.text) content.text = translateText(content.text);
        else if (typeof content === 'string') content = translateText(content);
        const _exempt = content && (content.delete || content.react || content.edit);
        const job = async () => {
            if (!_exempt && jid && jid !== "status@broadcast") {
                if (content && typeof content.text === "string" && content.text.length > 3500) content.text = protectContent.capText(content.text, { maxChars: 3500 }).text;
                if (content && typeof content.caption === "string" && content.caption.length > 1024) content.caption = content.caption.slice(0, 1024);
                const _t0 = Date.now();
                while (true) {
                    const _now = Date.now();
                    while (_hourWindow.length && _now - _hourWindow[0] > 3600000) _hourWindow.shift();
                    if (_hourWindow.length >= 900) { if (_now - _t0 > 60000) return undefined; await new Promise(r=>setTimeout(r,5000)); continue; }
                    const gate = protectRate.tryAcquire({ chat: jid });
                    if (gate.allowed) break;
                    if (_now - _t0 > 90000) return undefined; // stale drop, no burst dump
                    await new Promise(r => setTimeout(r, Math.min(Math.max(gate.retryAfterMs || 1000, 250), 5000)));
                }
                _hourWindow.push(Date.now());
                const gap = 700 + Math.random() * 1300 - (Date.now() - _lastSendAt);
                if (gap > 0) await new Promise(r => setTimeout(r, gap));
            }
            const result = await originalSendMessage(jid, content, options);
            _lastSendAt = Date.now();
            if (result && result.key && !(content && content.delete)) { try { trackKey(result.key, result.messageTimestamp); } catch (e) {} }
            return result;
        };
        if (_sendQueued > 60 && !_exempt) return Promise.resolve(undefined);
        _sendQueued++;
        const run = _sendChain.then(job, job).finally(() => { _sendQueued--; });
        _sendChain = run.catch(() => {});
        return run;
    };

    if (!state.creds.registered && !state.creds.me && !TARGET_PHONE_NUMBER) {
        console.log("\n⚠️ No session found and no owner number set. Set the OWNER_NUMBER env var (or config.bot.ownerNumber) to your WhatsApp number in international format, then restart to get a pairing code.");
    }

    if (!state.creds.registered && !state.creds.me && TARGET_PHONE_NUMBER) {
        console.log("\n📱 Generating Pairing Code for: " + TARGET_PHONE_NUMBER);
        setTimeout(async () => {
            try {
                let code = await sock.requestPairingCode(TARGET_PHONE_NUMBER.trim());
                code = code?.match(/.{1,4}/g)?.join("-") || code;
                console.log(`\n🔑 YOUR PAIRING CODE IS: ${code}\n`);
                console.log("Go to WhatsApp -> Linked Devices -> Link a Device -> Link with phone number instead, and enter this code.");
            } catch (error) {
                console.error("❌ Error requesting pairing code:", error);
            }
        }, 3000);
    } else {
        console.log("✅ Session found. Logging in directly...");
    }

    sock.ev.on("connection.update", (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === "close") {
            clearInterval(watchdog);
            stopReminderTimer();
            const decision = reconnectGuard.decide(lastDisconnect);
            console.log("Connection closed.", decision.reason, "reconnect:", decision.allow, "delayMs:", decision.delayMs);
            if (decision.allow) scheduleReconnect(decision.delayMs);
            else console.error("[protect] reconnect stopped:", decision.reason, "- manual check/re-pair needed.");
        } else if (connection === "open") {
            connectionOpened = true;
            setTimeout(() => { try { reconnectGuard.recordSuccess(); } catch(e){} }, 120000);
            console.log("🚀 Bot is online and connected successfully!");
            initVoiceCalls(sock).catch((e) => console.error("[call] init error:", e.message));
            console.log(getAutoReplyStatus());
            startReminderTimer();
            runStartupScan();
            // One-time send: Ayaz qawwali voice note to the group (user
            // order 2026-12-06). The flag file is deleted after a
            // successful send, so later restarts never resend it.
            sendQawwaliOnce(sock).catch((e) => {
                console.error("[qawwali-once] Failed:", e.message);
            });
            sendContactOnce(sock).catch((e) => {
                console.error("[contact-once] Failed:", e.message);
            });
        }
    });

    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("group-participants.update", (update) => {
        handleParticipantsUpdate(sock, update, isAllowedGroup, loadAutoReplyConfig).catch(() => {});
        try { const r = handleAutoRejoin(sock, update); if (r && r.catch) r.catch(() => {}); } catch (e) {}
    });
    global.__gaySock = sock;
    setTimeout(() => { try { const r = checkMembership(sock); if (r && r.catch) r.catch(() => {}); } catch (e) {} }, 8000);
    startGreetings(() => global.__gaySock, async () => {
        const cfg = loadAutoReplyConfig();
        const jids = [];
        for (const g of (cfg.groups || [])) {
            if (typeof g === "string" && g.endsWith("@g.us")) jids.push(g);
        }
        if (!jids.length && process.env.WA_SYNDICATE_JID) jids.push(process.env.WA_SYNDICATE_JID);
        if (!jids.length && process.env.SYNDICATE_GROUP_JID) jids.push(process.env.SYNDICATE_GROUP_JID);
        return jids;
    });

    // Clear-chat: history sync delivers older messages on connect —
    // remember their keys so "clear" can delete those too.
    sock.ev.on("messaging-history.set", ({ messages }) => {
        for (const m of messages || []) {
            try { trackKey(m.key, m.messageTimestamp); } catch (e) {}
        }
    });

    // ==========================
    // 3. AUTOMATIC STATUS VIEWER & MESSAGE HANDLER
    // ==========================
    const handleUpsertMessage = async (msg, type) => {
        if (!msg || !msg.key) return;
        console.log(`[upsert] type=${type} jid=${String(msg.key.remoteJid).split("@")[1] || "?"} alt=${String(msg.key.remoteJidAlt || "").split("@")[1] || "-"} stub=${msg.messageStubType || "-"} fromMe=${!!msg.key.fromMe} keys=${msg.message ? Object.keys(msg.message).join(",") : "none"}`);

        if (msg.key.remoteJid === "status@broadcast") {
            if (type === "notify" && !msg.key.fromMe && global.__statusViewOn === true) {
                const _now = Date.now();
                statusViewWindow = statusViewWindow.filter(t => _now - t < 3600000);
                if (statusViewWindow.length >= 10) return;
                statusViewWindow.push(_now);
                try {
                    await new Promise(r => setTimeout(r, 5000 + Math.random() * 10000));
                    await sock.readMessages([msg.key]);
                    console.log(`👀 Automatically viewed status from: ${msg.key.participant || "Unknown"}`);
                } catch (error) {
                    console.error("❌ Error viewing status:", error);
                }
            }
            return;
        }

        // Blocked senders: never reply to these numbers (user order
        // 2026-12-06). Runs before auto-reply AND command dispatch, so a
        // blocked sender gets zero replies anywhere — no auto-reply, no
        // command output, no error message. (The ADI X bot-chat path is
        // also covered: it only triggers from inside the handler below.)
        const blockedDigits = await blockedSenderDigits(sock, msg, msg.key.remoteJid.endsWith("@g.us"));
        if (blockedDigits) {
            console.log(`[blocked] ignored message from ${blockedDigits}`);
            return;
        }

        if (type !== "notify" && type !== "append") return;
        if (!msg.message) return;

        const sender = msg.key.remoteJid;
        const isGroup = sender.endsWith("@g.us");

        // Clear-chat: remember every group message key (all types,
        // media included) so the owner's "clear" can delete them all.
        if (isGroup) {
            try { trackKey(msg.key, msg.messageTimestamp); } catch (e) {}
        }

        const mType = Object.keys(msg.message)[0];
        let messageText = "";

        if (mType === "conversation") {
            messageText = msg.message.conversation;
        } else if (mType === "extendedTextMessage") {
            messageText = msg.message.extendedTextMessage?.text;
        } else if (mType === "ephemeralMessage") {
            const innerMsg = msg.message.ephemeralMessage?.message;
            if (innerMsg) {
                const innerType = Object.keys(innerMsg)[0];
                if (innerType === "conversation") messageText = innerMsg.conversation;
                else if (innerType === "extendedTextMessage") messageText = innerMsg.extendedTextMessage?.text;
                else messageText = innerMsg[innerType]?.caption || "";
            }
        } else {
            // Media captions can carry commands, e.g. sending a video
            // with caption ".channel" to post that same video.
            messageText = msg.message[mType]?.caption || "";
        }

        // Clear-chat (user order 2026-12-06): the owner writes "clear" in
        // a group -> delete all tracked group messages for everyone.
        // Only his own numbers trigger it; anyone else's "clear" is
        // just a normal message.
        if (isGroup && messageText && messageText.trim().toLowerCase() === "clear") {
            if (await isClearSender(sock, msg)) {
                console.log(`[clear] triggered in ${sender}`);
                // Non-blocking: history fetch + 1s/message deletes can
                // take minutes; awaiting froze this handler batch.
                runClear(sock, sender).then(async (res) => {
                if (res) {
                    try {
                        const note = await sock.sendMessage(sender, {
                            text: `🧹 Chat cleared — deleted ${res.ok} messages.`
                        });
                        if (note && note.key) {
                            setTimeout(() => {
                                sock.sendMessage(sender, { delete: note.key }).catch(() => {});
                            }, 8000);
                        }
                    } catch (e) {}
                }
                }).catch((e) => console.error("[clear] failed:", e.message));
                return;
            }
        }

        // Images have no text, so the handler used to return here before
        // the auto-sticker ever ran — that was the whole bug ("send ki
        // chat main but nothing", zero [auto-sticker] lines): the sticker
        // hook sat behind this early return and was unreachable for images.
        // Give it a chance first; it returns false fast for non-images.
        // Anti view-once (user order 2026-12-13): view-once media is
        // resent as a normal message. Runs before the no-text branch
        // because view-once media may carry a caption.
        if (await tryAntiViewOnce(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig)) return;

        if (!messageText) {
            // Auto features for media (user orders 2026-12-06/07):
            // image -> sticker (+ OCR text when the image has text),
            // voice note -> Roman Urdu text, document -> summary.
            // Each checks the media type itself and fails silently.
            const stickered = await tryAutoSticker(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig);
            if (stickered) {
                tryOcrText(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig).catch(() => {});
                return;
            }
            const transcript = await tryVoiceText(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig);
            if (transcript) {
                if (typeof transcript === "string") {
                    tryVoiceReply(sock, msg, sender, transcript).catch(() => {});
                }
                return;
            }
            if (await tryAnimatedSticker(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig)) return;
            if (await tryDocSummary(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig)) return;
            // Image whose sticker failed: OCR may still read its text.
            tryOcrText(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig).catch(() => {});
            return;
        }

        // ==========================
        // 4. CONDITIONAL ANTI-LINK FEATURE
        // ==========================
        if (isGroup) {
            const settings = getGroupSettings(sender);
            const antiLinkActive = settings.antiLink !== undefined ? settings.antiLink : config.groups?.defaultAntiLink;
            
            if (antiLinkActive) {
                const linkRegex = /(https?:\/\/|chat\.whatsapp\.com|www\.)/i;
                
                if (linkRegex.test(messageText)) {
                    try {
                        await sock.sendMessage(sender, { delete: msg.key });
                        await sock.sendMessage(sender, { 
                            text: `⚠️ Links are not allowed in this group!` 
                        }, { quoted: msg });
                        
                        console.log(`🛡️ Anti-link triggered in group ${sender}. Link message deleted.`);
                        return;
                    } catch (error) {
                        console.error("❌ Anti-link action failed (Bot might not be admin):", error);
                    }
                }
            }
        }

        // ==========================
        // 5. COMMAND DISPATCHER (Flexible Prefix with Mode Check)
        // ==========================
        let trimmedText = messageText.trim();
        // ". setmain" (dot + space) typed by hand must work like
        // ".setmain" (live report 2026-12-16: .setmain not working).
        trimmedText = trimmedText.replace(/^([.,])\s+(?=[A-Za-z])/, "$1");

        // Natural-language trigger: "gay <command> ..." works like ".<command> ...".
        // e.g. "gay tagall", "gay groupinfo", "gay ping".
        // Only rewrites when the word after "gay" is a real command name;
        // anything else ("gay kese ho?") falls through to the AI auto-reply.
        // Bare "menu" (any case) shows the menu (user order 2026-12-07).
        if (/^menu$/i.test(trimmedText)) trimmedText = ".menu";
        const gayMatch = trimmedText.match(/^(?:hope|gay|g)\s+([A-Za-z0-9_]+)(?:\s+([\s\S]*))?$/i);
        // "gay voice off/on" is the voice-reply toggle (natural.js),
        // NOT the .voice TTS command (live bug 2026-12-07).
        const isVoiceToggle = gayMatch && gayMatch[1].toLowerCase() === "voice"
            && /\b(off|on|band|chalu|note)\b/i.test(gayMatch[2] || "");
        if (gayMatch && commands.has(gayMatch[1].toLowerCase()) && !isVoiceToggle) {
            const cmd = gayMatch[1].toLowerCase();
            // cleanCommandArgs strips question filler words for the four
            // natural commands ("gay weather kya hai" -> ".weather Rome",
            // not ".weather kya hai"); other commands keep args verbatim.
            const cleanedArgs = cleanCommandArgs(cmd, gayMatch[2] || "");
            trimmedText = "." + cmd + (cleanedArgs ? " " + cleanedArgs : "");
            console.log(`🔁 Natural trigger: "${require("./utils/secretGuard").scrubSecrets(messageText.trim())}" -> "${require("./utils/secretGuard").scrubSecrets(trimmedText)}"`);
        }

        const configuredPrefix = config.bot?.prefix || ",";
        let customPrefix = null; try { customPrefix = require("./utils/bigPack").bucket("botSettings").prefix; } catch (e) {}
        const allowedPrefixes = [".", ",", configuredPrefix, customPrefix].filter(Boolean);
        let usedPrefix = null;

        for (const p of allowedPrefixes) {
            if (trimmedText.startsWith(p)) {
                usedPrefix = p;
                break;
            }
        }

        if (!usedPrefix) {
            // Automatic reel download (user order 2026-12-06): ANY reel
            // link in an allow-listed group gets its video sent — no "gay"
            // and no ".reel" needed. Runs before maybeAutoReply so an
            // addressed reel link ("gay <link>") is also sent exactly once
            // here instead of falling through to the natural dispatcher.
            // Commands (".reel <link>") never reach this branch.
            if (isGroup && !msg.key.fromMe && (await isAllowedGroup(sock, sender, loadAutoReplyConfig()))) {
                const autoReelUrl = extractReelUrl(trimmedText);
                if (autoReelUrl) {
                    const reelCmd = commands.get("reel");
                    if (reelCmd) {
                        const _rv = protectCooldown.check({ userId: msg.key.participant || sender, chatId: sender, command: "reel", text: autoReelUrl, isOwner: false });
                        if (!_rv.allowed) return;
                        console.log(`🎬 Auto-reel: ${autoReelUrl}`);
                        await reelCmd.execute(sock, msg, sender, [autoReelUrl]);
                        return;
                    }
                }
            }
            // (Auto-sticker runs at the no-text early return above —
            // images never reach this branch, they have no messageText.)
            // Pending .song choice: Professor replies 1 (all bridges)
            // or 2 (WhatsApp only) — consume it before auto-reply.
            try {
                const psCmd = commands.get("ps");
                if (psCmd && typeof psCmd.handleChoiceReply === "function"
                    && await psCmd.handleChoiceReply(sock, msg, sender, trimmedText)) return;
                const songCmd = commands.get("song");
                if (songCmd && typeof songCmd.handleChoiceReply === "function"
                    && await songCmd.handleChoiceReply(sock, msg, sender, trimmedText)) return;
            } catch (e) {}
            // No command prefix: let the group auto-reply handle it (Syndicate group only).
            await maybeAutoReply(sock, msg, { sender, messageText: trimmedText, isGroup });
            return;
        }

        const currentMode = config.bot?.mode || "public";
        const ownerJid = (config.bot?.ownerNumber || "") + "@s.whatsapp.net";
        const isOwner = sender === ownerJid || msg.key.fromMe;

        if (currentMode === "private" && !isOwner) {
            return; 
        }

        const args = trimmedText.slice(usedPrefix.length).trim().split(/ +/);
        let commandName = args.shift().toLowerCase();
        if (trimmedText === ".") commandName = "deleted"; // only dot = deleted messages (.d is Discord now)

        if (commands.has(commandName)) {
            // Ban-protection: per-user command cooldown/anti-spam.
            // Owner (owner) exempt; blocked attempts dropped silently.
            try {
                const _uid = msg.key.participant || msg.key.participantAlt || sender;
                const _owner = await isClearSender(sock, msg).catch(() => false);
                const _v = protectCooldown.check({ userId: _uid, chatId: sender, command: commandName, text: trimmedText, isOwner: _owner });
                if (!_v.allowed) { console.log(`[protect] cooldown drop ${commandName} ${_v.reason}`); return; }
            } catch (e) {}
            try {
                console.log(`⚡ Executing command: ${commandName}`);
                
                if (config.features?.autoTyping) {
                    await sock.sendPresenceUpdate('composing', sender);
                }

                try { const B = require("./utils/bigPack"); const cs = B.bucket("cmdStats"); cs[commandName] = (cs[commandName] || 0) + 1; B.saveState();
                const gs = require("./utils/settings").getGroupSettings("__global");
                if (gs.botPaused && !["shutdown","restart","ping","menu","help"].includes(commandName)) return;
            } catch (e) {}
            await commands.get(commandName).execute(sock, msg, sender, args);
            } catch (error) {
                console.error(`❌ Error executing ${commandName}:`, error && error.message || error);
                // Ban-protection: at most 1 error reply/chat/min, none
                // for rate-limit/connection errors (replying worsens it).
                try {
                    const cls = protectErrors.classifyError(error);
                    if (cls.shouldReply && protectErrors.defaultErrorReplyLimiter.tryAcquire(sender, cls.kind).allowed) {
                        await sock.sendMessage(sender, { text: "❌ An error occurred while executing this command." }, { quoted: msg }).catch(() => {});
                    }
                } catch (e) {}
            }
        }
    };
    sock.ev.on("messages.upsert", async ({ messages, type }) => {
        for (const msg of messages || []) {
            try { await handleUpsertMessage(msg, type); }
            catch (e) { console.error("[upsert] handler failed:", e.message); }
        }
    });
}

// Bug audit 2026-12-14: single reconnect path with guard+delay.
// Bare startBot() on every close could spawn overlapping sockets
// and an unhandled rejection if auth/socket setup threw.
let reconnectTimer = null;
function scheduleReconnect(delayMs) {
    if (reconnectTimer) return;
    const wait = Math.min(Math.max(Number(delayMs) || 5000, 1000), 300000);
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        startBot().catch((e) => {
            console.error("[reconnect] failed:", e.message);
            const d = reconnectGuard.decide(null);
            if (d.allow) scheduleReconnect(d.delayMs);
        });
    }, wait);
}
startBot().catch((e) => {
    console.error("[startup] failed:", e.message);
    const d = reconnectGuard.decide(null);
    if (d.allow) scheduleReconnect(d.delayMs);
});
