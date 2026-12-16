// bridgeSend.js — shared "send this text to a bridge" helper (slice A).
//
// Contract (other agents rely on this exact shape):
//   sendToBridge(target, text) -> Promise<Array<{target, label, ok, error}>>
//     target: "all" | "t" | "t2" | "t3" | "d" | "ps"
//     One result per bridge, in t, t2, t3, d, ps order. Each bridge is
//     tried independently: one failure never stops the others, and this
//     function never throws. error is "" on success, otherwise a short
//     English reason (a "skipped — ..." note when t3 is unavailable,
//     not logged in, or has no chat chosen).
//
// Reuses the existing bridge send functions (each keeps its own pacing
// and hourly caps): telegramBridge account1/account2.sendToTelegram,
// discordBridge.sendToDiscord, psBridge.sendToPs. The Telegram3 module
// is being built in parallel, so it is resolved dynamically/optionally
// (telegramBridge.account3, ./telegramBridge3, or ./telegram3Bridge).
// Text is capped at 900 characters; PS keeps its own 500-char limit and
// reports an honest error instead of silently truncating. Sends are
// sequential with a small gap, plus an overall hourly cap.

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

let gapMs = 1000;
let capPerHour = 30; // target-sends per hour across all bridges
let sendTimes = [];
let senderOverrides = null; // test hook only

function cleanError(e) {
    let msg = String((e && e.message) || e || "unknown error");
    // Never surface long digit runs (numbers/ids) or token-like strings.
    msg = msg.replace(/\d{10,}/g, "[number]").replace(/\s+/g, " ").trim();
    return msg.slice(0, 200) || "unknown error";
}

// Resolve the parallel-built Telegram3 bridge, if it exists yet.
// Returns { account } where account may expose sendToTelegram/status,
// or null when no t3 module/account is available.
function resolveT3() {
    try {
        const tg = require("./telegramBridge");
        const acct = tg.account3 || tg.telegram3 || null;
        if (acct && typeof acct.sendToTelegram === "function") return { account: acct };
    } catch (e) { /* fall through to standalone modules */ }
    for (const name of ["./telegramBridge3", "./telegram3Bridge"]) {
        try {
            const mod = require(name);
            const acct = (mod && (mod.account3 || mod.telegram3 || mod.account)) || mod;
            if (acct && (typeof acct.sendToTelegram === "function" || typeof acct.send === "function")) {
                return { account: acct };
            }
        } catch (e) { /* module not built yet / not loadable */ }
    }
    return null;
}

// Status of t3 for .bridge: { available, status } — status may be null
// when the module exposes none (honest unknown, never guessed).
function getT3Status() {
    const found = resolveT3();
    if (!found) return { available: false, status: null };
    let status = null;
    try {
        if (typeof found.account.status === "function") status = found.account.status();
    } catch (e) { status = null; }
    return { available: true, status };
}

function defaultSenders() {
    return {
        t: async (text) => require("./telegramBridge").account1.sendToTelegram(text),
        t2: async (text) => require("./telegramBridge").account2.sendToTelegram(text),
        t3: async (text) => {
            const found = resolveT3();
            if (!found) throw new Error("skipped — Telegram3 bridge is not available yet");
            const acct = found.account;
            if (typeof acct.status === "function") {
                let st = null;
                try { st = acct.status(); } catch (e) { st = null; }
                if (st && !st.configured) throw new Error("skipped — Telegram3 is not configured yet");
                if (st && !st.loggedIn) throw new Error("skipped — Telegram3 is not logged in yet (.t3 login in private chat)");
                if (st && !st.chat) throw new Error("skipped — no Telegram3 chat chosen yet (.t3 chats, then .t3 set <number>)");
            }
            if (typeof acct.sendToTelegram === "function") return acct.sendToTelegram(text);
            return acct.send(text);
        },
        d: async (text) => require("./discordBridge").sendToDiscord(text),
        ps: async (text) => {
            if (text.length > PS_TEXT_CAP) {
                throw new Error("message is too long for PS (" + text.length + "/" + PS_TEXT_CAP + " characters)");
            }
            return require("./psBridge").sendToPs(text);
        },
    };
}

async function sendToBridge(target, text) {
    const wanted = String(target || "").trim().toLowerCase();
    const body = String(text == null ? "" : text).trim().slice(0, TEXT_CAP);
    let targets;
    if (wanted === "all") targets = ORDER.slice();
    else if (ORDER.includes(wanted)) targets = [wanted];
    else {
        return [{
            target: wanted || "?",
            label: wanted || "?",
            ok: false,
            error: "unknown target — use all, t, t2, t3, d or ps",
        }];
    }
    if (!body) {
        return targets.map((t) => ({ target: t, label: LABELS[t], ok: false, error: "empty message" }));
    }

    const senders = senderOverrides || defaultSenders();
    const results = [];
    for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (i > 0 && gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
        const now = Date.now();
        sendTimes = sendTimes.filter((x) => now - x < 3600000);
        if (sendTimes.length >= capPerHour) {
            results.push({ target: t, label: LABELS[t], ok: false, error: "hourly bridge send cap reached, try again later" });
            continue;
        }
        sendTimes.push(now);
        try {
            await senders[t](body);
            results.push({ target: t, label: LABELS[t], ok: true, error: "" });
        } catch (e) {
            results.push({ target: t, label: LABELS[t], ok: false, error: cleanError(e) });
        }
    }
    return results;
}

module.exports = {
    sendToBridge,
    getT3Status,
    LABELS,
    TEXT_CAP,
    // Test hooks (not part of the relay contract).
    _setSenders: (map) => { senderOverrides = map || null; },
    _setOptions: (opts) => {
        if (opts && Number.isFinite(opts.gapMs)) gapMs = opts.gapMs;
        if (opts && Number.isFinite(opts.capPerHour)) capPerHour = opts.capPerHour;
        if (opts && opts.resetCap) sendTimes = [];
    },
};
