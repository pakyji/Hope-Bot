// telegramBotFather.js — BotFather Telegram bot (@MrLondaBot).
//
// This bot does ONE thing (owner order, 27 Dec 2026): WhatsApp
// number check. Send a number in a private chat and it replies
// Registered / Not Registered, using Hope Bot's own Baileys session.
// /check <number> is a fallback; /start and /help show short usage.
// All other former Hope commands are removed from this bot surface —
// WhatsApp/Discord/PS commands and the .t/.t2 userbot bridges in
// utils/telegramBridge.js are untouched.
//
// Access: if TELEGRAM_OWNER_ID(S) is configured, only those Telegram
// ids may check. Otherwise private-chat-only plus a per-user rate
// limit (one number at a time, no bulk checking). Groups never
// trigger a check.
//
// Token lives in the TELEGRAM_BOT_TOKEN deployment env, never
// printed or logged. One token = one getUpdates poller.

const waCheck = require("./waNumberCheck");

const API_BASE = "https://api.telegram.org";
const BOT_COMMANDS = [
    { command: "check", description: "Check a WhatsApp number" },
    { command: "start", description: "How to check a number" },
    { command: "help", description: "How to check a number" },
];
const HELP_TEXT = "Send one number with country code.\nExample: +14155550123\n\nI will reply if it is registered on WhatsApp.";

function scrub(err) {
    return String((err?.message) || err || "error")
        .replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot<redacted>")
        .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "<redacted>")
        .slice(0, 300);
}

function parseIdList(value) {
    if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
    return String(value || "").split(/[\s,;]+/).map((v) => v.trim()).filter(Boolean);
}

function createTelegramBotFather(defaultOpts) {
    const base = defaultOpts || {};
    let opts = { ...base };
    let running = false;
    let polling = false;
    let offset = 0;
    let botInfo = null;
    let commandsSet = 0;
    let lastError = "";
    let conflict = false;
    let startedAt = null;
    let failures = 0;
    let pollPromise = null;
    let pollAbort = null;
    const stopWaiters = [];
    const seenUpdateIds = new Set();
    const rateLimiter = waCheck.createRateLimiter(opts.rateLimit);

    function token() {
        return String(opts.token || process.env.TELEGRAM_BOT_TOKEN || "").trim();
    }
    function configured() { return Boolean(token()); }
    function fetchImpl() { return opts.fetchImpl || fetch; }
    function logger() { return opts.logger || console; }
    function ownerIds() {
        return [
            ...parseIdList(opts.ownerIds),
            ...parseIdList(process.env.TELEGRAM_OWNER_ID),
            ...parseIdList(process.env.TELEGRAM_OWNER_IDS),
        ];
    }
    function sleep(ms) {
        if (typeof opts.sleep === "function") return opts.sleep(ms);
        return new Promise((resolve) => {
            const t = setTimeout(resolve, ms);
            stopWaiters.push(() => { clearTimeout(t); resolve(); });
        });
    }

    async function api(method, body, callOpts) {
        const t = token();
        if (!t) throw new Error("Telegram bot token is not set (TELEGRAM_BOT_TOKEN env).");
        const timeoutMs = (callOpts?.timeoutMs) || 20000;
        let res;
        try {
            res = await fetchImpl()(`${API_BASE}/bot${t}/${method}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body || {}),
                signal: (callOpts?.signal) || AbortSignal.timeout(timeoutMs),
            });
        } catch (e) {
            if (e && (e.name === "AbortError" || e.name === "TimeoutError") && !running) throw e;
            throw new Error(`Telegram network error (${method})`);
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
            const err = new Error("Telegram HTTP " + res.status
                + (data.description ? `: ${String(data.description).slice(0, 160)}` : ""));
            err.status = res.status;
            throw err;
        }
        return data.result;
    }

    async function setupProfile() {
        const steps = [
            ["setMyShortDescription", { short_description: "Send a number to check if it is on WhatsApp." }],
            ["setMyDescription", { description: "WhatsApp number check.\n\nSend one number with country code in a private chat, for example +14155550123, and I will reply if it is registered on WhatsApp." }],
        ];
        const done = [];
        for (const [method, body] of steps) {
            try { await api(method, body); done.push(method); }
            catch (e) { logger().error(`[telegramBotFather] ${method} failed:`, scrub(e)); }
        }
        if (done.length) logger().log(`[telegramBotFather] profile set: ${done.join(", ")}`);
        return done;
    }

    async function setCommands() {
        await api("setMyCommands", { commands: BOT_COMMANDS });
        commandsSet = BOT_COMMANDS.length;
        return { ok: true, count: commandsSet, commands: BOT_COMMANDS };
    }

    async function reply(message, text) {
        const body = {
            chat_id: message.chat.id,
            text: String(text).slice(0, 4096),
            disable_web_page_preview: true,
        };
        if (message.message_id) body.reply_to_message_id = message.message_id;
        return api("sendMessage", body);
    }

    async function runCheck(message, rawNumber) {
        const digits = waCheck.normalizeNumber(rawNumber);
        if (!digits) {
            await reply(message, waCheck.USAGE);
            return { ok: true, code: "invalid_number" };
        }
        const senderId = String(message.from?.id || "");
        const owners = ownerIds();
        if (owners.length && !owners.includes(senderId)) {
            await reply(message, "This bot is private.");
            return { ok: true, code: "not_owner" };
        }
        if (!rateLimiter.allow(senderId)) {
            await reply(message, "Slow down. Try again in a few seconds.");
            return { ok: true, code: "rate_limited" };
        }
        const checker = typeof opts.checkWhatsAppNumber === "function"
            ? opts.checkWhatsAppNumber
            : (d) => waCheck.checkWhatsAppNumber(d, { getSock: opts.getWhatsAppSock });
        const result = await checker(digits);
        if (!result || !result.ok) {
            await reply(message, "WhatsApp offline. Try later.");
            return { ok: true, code: "whatsapp_offline" };
        }
        if (!result.registered) {
            await reply(message, `❌ +${digits} Not registered on WhatsApp`);
            return { ok: true, code: "checked", registered: false };
        }
        const p = result.profile || {};
        const yn = (v) => (v === true ? "Yes" : v === false ? "No" : "not public");
        const lines = [
            `✅ +${digits} Registered on WhatsApp`,
            `Profile photo: ${yn(p.photo)}`,
            `About: ${p.about ? String(p.about).slice(0, 100) : "not public"}`,
            `Business account: ${yn(p.business)}${p.business && p.category ? ` (${String(p.category).slice(0, 60)})` : ""}`,
        ];
        await reply(message, lines.join("\n"));
        return { ok: true, code: "checked", registered: Boolean(result.registered) };
    }

    async function handleUpdate(update) {
        if (!update || update.update_id == null) return { ok: false, code: "bad_update" };
        const updateId = Number(update.update_id);
        if (seenUpdateIds.has(updateId)) return { ok: true, code: "duplicate", updateId };
        seenUpdateIds.add(updateId);
        if (seenUpdateIds.size > 1000) {
            for (const id of [...seenUpdateIds].slice(0, 500)) seenUpdateIds.delete(id);
        }
        if (updateId >= offset) offset = updateId + 1;

        const message = update.message;
        if (!message?.chat) return { ok: true, code: "ignored", updateId };
        if (message.from?.is_bot) return { ok: true, code: "ignored_bot", updateId };
        // Private chat only — groups never trigger a check.
        if (message.chat.type !== "private") return { ok: true, code: "ignored_group", updateId };

        const text = String(message.text || "").trim();
        if (!text) return { ok: true, code: "ignored_no_text", updateId };

        // Main flow: just send the number.
        if (waCheck.isNumberAttempt(text)) {
            return { ...(await runCheck(message, text)), updateId };
        }

        const cmd = text.match(/^\/(start|help|check)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
        if (cmd) {
            const name = cmd[1].toLowerCase();
            if (name === "check" && cmd[2]) {
                return { ...(await runCheck(message, cmd[2].trim())), updateId };
            }
            await reply(message, HELP_TEXT);
            return { ok: true, code: "help", updateId };
        }

        // Every other former command is removed from this bot.
        await reply(message, HELP_TEXT);
        return { ok: true, code: "help", updateId };
    }

    async function pollOnce() {
        const timeoutSec = Number.isFinite(opts.pollTimeoutSec) ? opts.pollTimeoutSec : 25;
        pollAbort = new AbortController();
        const updates = await api("getUpdates", {
            offset,
            timeout: timeoutSec,
            allowed_updates: ["message"],
        }, { timeoutMs: (timeoutSec + 15) * 1000, signal: pollAbort.signal });
        for (const update of updates || []) {
            try {
                await handleUpdate(update);
            } catch (e) {
                lastError = scrub(e);
                logger().error("[telegramBotFather] update failed:", lastError);
                if (update && update.update_id != null && Number(update.update_id) >= offset) {
                    offset = Number(update.update_id) + 1;
                }
            }
        }
        return (updates || []).length;
    }

    async function pollLoop() {
        polling = true;
        while (running) {
            try {
                await pollOnce();
                failures = 0;
                conflict = false;
            } catch (e) {
                if (!running) break;
                lastError = scrub(e);
                if (e.status === 401 || e.status === 404) {
                    logger().error(`[telegramBotFather] token rejected (HTTP ${e.status}) — polling stopped. Check TELEGRAM_BOT_TOKEN.`);
                    running = false;
                    break;
                }
                if (e.status === 409) {
                    conflict = true;
                    logger().error("[telegramBotFather] another instance is polling this bot (HTTP 409) — backing off. One token, one poller.");
                } else {
                    logger().error("[telegramBotFather] polling error:", lastError);
                }
                failures++;
                const baseDelay = e.status === 409 ? 30000 : 5000;
                await sleep(Math.min(60000, baseDelay * failures));
            }
        }
        polling = false;
    }

    function status() {
        return {
            configured: configured(),
            running,
            polling,
            username: botInfo ? botInfo.username || "" : "",
            botId: botInfo ? String(botInfo.id || "") : "",
            offset,
            commandsSet,
            conflict,
            ownerConfigured: ownerIds().length > 0,
            mode: "whatsapp-number-check",
            lastError,
            startedAt,
        };
    }

    async function start(startOpts) {
        if (startOpts) opts = { ...opts, ...startOpts };
        if (running) return status();
        if (!configured()) {
            lastError = "TELEGRAM_BOT_TOKEN not set";
            logger().log("[telegramBotFather] TELEGRAM_BOT_TOKEN not set — BotFather bot idle.");
            return status();
        }
        running = true;
        startedAt = new Date().toISOString();
        lastError = "";
        conflict = false;
        try {
            const me = await api("getMe", {});
            botInfo = { id: me?.id, username: (me?.username) || "" };
        } catch (e) {
            lastError = scrub(e);
            if (e.status === 401 || e.status === 404) {
                running = false;
                logger().error(`[telegramBotFather] token rejected (HTTP ${e.status}) — not starting. Check TELEGRAM_BOT_TOKEN.`);
                return status();
            }
            logger().error("[telegramBotFather] getMe failed:", lastError);
        }
        if (opts.setupProfileOnStart !== false) { try { await setupProfile(); } catch (_e) {} }
        if (opts.setCommandsOnStart !== false) {
            try {
                const out = await setCommands();
                logger().log("[telegramBotFather] slash menu set (" + out.count + " commands)"
                    + (botInfo?.username ? ` for @${botInfo.username}` : ""));
            } catch (e) {
                lastError = scrub(e);
                logger().error("[telegramBotFather] setMyCommands failed:", lastError);
                if (e.status === 401 || e.status === 404) {
                    running = false;
                    return status();
                }
            }
        }
        pollPromise = pollLoop().catch((e) => {
            lastError = scrub(e);
            polling = false;
        });
        return status();
    }

    async function stop() {
        running = false;
        for (const wake of stopWaiters.splice(0)) {
            try { wake(); } catch (_e) {}
        }
        if (pollAbort) {
            try { pollAbort.abort(); } catch (_e) {}
        }
        if (pollPromise) {
            const waitMs = Number.isFinite(opts.stopWaitMs) ? opts.stopWaitMs : 3000;
            await Promise.race([
                pollPromise.catch(() => {}),
                new Promise((resolve) => { setTimeout(resolve, waitMs); }),
            ]);
            pollPromise = null;
        }
        polling = false;
        return status();
    }

    return {
        start,
        stop,
        status,
        handleUpdate,
        setCommands,
        setupProfile,
        _pollOnce: pollOnce,
        _seenUpdateIds: seenUpdateIds,
        _setBotInfo: (info) => { botInfo = info; },
        _setOffset: (n) => { offset = Number(n) || 0; },
    };
}

const singleton = createTelegramBotFather();

module.exports = {
    createTelegramBotFather,
    BOT_COMMANDS,
    start: (opts) => singleton.start(opts),
    stop: () => singleton.stop(),
    status: () => singleton.status(),
    handleUpdate: (update) => singleton.handleUpdate(update),
    setCommands: () => singleton.setCommands(),
    _singleton: singleton,
};
