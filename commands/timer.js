// timer.js — .timer <duration> [label] | .timer list | .timer cancel <id>
// In-memory countdown (setTimeout), max 1 hour. Not persisted: a bot restart
// cancels pending timers (use .reminder for anything that must survive).
const B = require("../utils/bigPack");

const MAX_MS = 60 * 60 * 1000; // 1 hour cap
const MAX_PER_CHAT = 5;
const MAX_LABEL = 200;
const UNIT_MS = { s: 1000, m: 60000, h: 3600000 };
const UNIT_RE = /(\d+(?:\.\d+)?)(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)/gi;

// id -> {id, chat, label, at, by, handle}
const timers = new Map();

// Parse a duration token like "30s", "10m", "1h" or compound "1h30m".
function parseDurationToken(token) {
    const t = String(token || "").trim().toLowerCase();
    if (!t) return null;
    let ms = 0, consumed = 0, m;
    UNIT_RE.lastIndex = 0;
    while ((m = UNIT_RE.exec(t)) !== null) {
        if (m.index !== consumed) return null;
        consumed += m[0].length;
        ms += parseFloat(m[1]) * UNIT_MS[m[2][0]];
    }
    if (!consumed || consumed !== t.length || !(ms > 0)) return null;
    return Math.round(ms);
}

// Pull the duration off the front of args ("5m" or split "5 m").
function parseArgs(args) {
    if (!args.length) return null;
    const one = parseDurationToken(args[0]);
    if (one) return { ms: one, rest: args.slice(1) };
    if (/^\d+(?:\.\d+)?$/.test(args[0]) && args[1]) {
        const two = parseDurationToken(args[0] + args[1]);
        if (two) return { ms: two, rest: args.slice(2) };
    }
    return null;
}

function fmtDur(ms) {
    const s = Math.max(1, Math.round(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const parts = [];
    if (h) parts.push(h + "h");
    if (m) parts.push(m + "m");
    if (sec && !h) parts.push(sec + "s");
    return parts.join(" ") || "0s";
}

const USAGE = "⏱️ *Timer*\n" +
    "• .timer 5m — 5-minute countdown, I'll tag you when it ends\n" +
    "• .timer 30s Tea / .timer 1h — you can add a label too (max 1 hour)\n" +
    "• .timer list — running timers\n" +
    "• .timer cancel <id> — cancel a timer";

module.exports = B.safe("timer", "Countdown timer (max 1h). Usage: .timer 5m [label] | list | cancel <id>", async (sock, msg, sender, args) => {
    const sub = String(args[0] || "").toLowerCase();

    if (!args.length || sub === "help") return B.send(sock, msg, sender, USAGE);

    if (sub === "list") {
        const mine = [...timers.values()].filter((t) => t.chat === sender).sort((a, b) => a.at - b.at);
        if (!mine.length) return B.send(sock, msg, sender, "⏱️ No timer is running in this chat, friend.");
        const now = Date.now();
        const lines = mine.map((t) =>
            `• \`${t.id}\` — ${fmtDur(Math.max(0, t.at - now))} left${t.label ? ` (${t.label})` : ""} @${t.by}`);
        return B.send(sock, msg, sender, `⏱️ *Timers (${mine.length})*\n${lines.join("\n")}\n\nCancel: .timer cancel <id>`);
    }

    if (sub === "cancel" || sub === "stop" || sub === "delete" || sub === "remove") {
        const id = String(args[1] || "").trim();
        if (!id) return B.send(sock, msg, sender, "Usage: .timer cancel <id>\nTo see IDs: .timer list");
        const t = timers.get(id);
        if (!t || t.chat !== sender) return B.send(sock, msg, sender, `❌ Timer \`${id}\` was not found in this chat. Check with .timer list.`);
        if (t.by !== B.userKey(msg, sender) && String(sender).endsWith("@g.us") && !(await B.isAdmin(sock, msg, sender).catch(() => false))) {
            return B.send(sock, msg, sender, "⛔ This is someone else's timer — only they or a group admin can cancel it.");
        }
        clearTimeout(t.handle);
        timers.delete(id);
        return B.send(sock, msg, sender, `🛑 Timer cancelled (\`${id}\`)${t.label ? `: ${t.label}` : ""}.`);
    }

    const parsed = parseArgs(args);
    if (!parsed) return B.send(sock, msg, sender, "❌ I didn't understand that duration, friend. Example: .timer 5m\n" + USAGE);
    if (parsed.ms > MAX_MS) return B.send(sock, msg, sender, "❌ A timer can be at most 1 hour (1h), friend. For longer, use .reminder.");
    const label = parsed.rest.join(" ").trim().slice(0, MAX_LABEL);
    const running = [...timers.values()].filter((t) => t.chat === sender).length;
    if (running >= MAX_PER_CHAT) return B.send(sock, msg, sender, `❌ ${MAX_PER_CHAT} timers are already running in this chat. Cancel one first.`);

    const by = B.userKey(msg, sender);
    let id;
    do { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5); } while (timers.has(id));
    const at = Date.now() + parsed.ms;
    const handle = setTimeout(() => {
        timers.delete(id);
        sock.sendMessage(sender, {
            text: `⏰ @${by} Timer finished!${label ? ` (${label})` : ""} ${fmtDur(parsed.ms)} is up, friend.`,
            mentions: [by + "@s.whatsapp.net"],
        }).catch(() => {});
    }, parsed.ms);
    if (handle.unref) handle.unref();
    timers.set(id, { id, chat: sender, label, at, by, handle });

    return B.send(sock, msg, sender,
        `⏱️ Timer started! *${fmtDur(parsed.ms)}* — I'll tag you when it's done${label ? ` — ${label}` : ""}.\nID: \`${id}\` — cancel: .timer cancel ${id}`);
});
