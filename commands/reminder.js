// reminder.js — .reminder <duration> <text> | .reminder list | .reminder cancel <id>
// Stored in bucket('reminders2') as {id, chat, text, at, by}; the integrator
// timer (utils/autoFeatures.js, 20s poll) sends due reminders. The stored text
// starts with @<by> so the integrator's mentions:[by] actually tags the user.
const B = require("../utils/bigPack");

const MAX_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_PER_CHAT = 50;
const MAX_TEXT = 1000;
const UNIT_MS = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
const UNIT_RE = /(\d+(?:\.\d+)?)(days?|d|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)/gi;

// Parse a duration token like "30s", "10m", "2h" or compound "1h30m".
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

// Pull the duration off the front of args ("10m" or split "10 m").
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
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60), sec = s % 60;
    const parts = [];
    if (d) parts.push(`${d}d`);
    if (h) parts.push(`${h}h`);
    if (m) parts.push(`${m}m`);
    if (sec && !d && !h) parts.push(`${sec}s`);
    return parts.join(" ") || "0s";
}

function fmtWhen(at) {
    try {
        return new Date(at).toLocaleString("en-GB", {
            timeZone: process.env.TIMEZONE || "UTC", day: "2-digit", month: "short",
            hour: "2-digit", minute: "2-digit", hour12: false,
        });
    } catch (_e) { return new Date(at).toISOString(); }
}

function newId(bucket) {
    let id;
    do { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
    while (bucket[id]);
    return id;
}

// Stored text carries the @mention; strip it back off for list/cancel display.
const displayText = (item) => String(item.text || "").replace(/^@\S+\s+/, "");

const USAGE = "⏰ *Reminder*\n" +
    "• .reminder 10m <text> — you will be tagged and reminded after 10 minutes\n" +
    "• .reminder 2h <text> / .reminder 1d <text> / .reminder 1h30m <text>\n" +
    "• .remind works too — same command, shorter name\n" +
    "• .reminder list — pending reminders\n" +
    "• .reminder cancel <id> — cancel it";

module.exports = B.safe("reminder", "Set a reminder. Usage: .remind 10m <text> | list | cancel <id> (.reminder works too)", async (sock, msg, sender, args) => {
    const bucket = B.bucket("reminders2");
    const sub = String(args[0] || "").toLowerCase();

    if (!args.length || sub === "help") return B.send(sock, msg, sender, USAGE);

    if (sub === "list") {
        const mine = Object.values(bucket)
            .filter((i) => i && i.chat === sender)
            .sort((a, b) => a.at - b.at);
        if (!mine.length) return B.send(sock, msg, sender, "⏰ There are no pending reminders in this chat, friend.");
        const now = Date.now();
        const lines = mine.map((i) =>
            `• \`${i.id}\` — ${fmtDur(Math.max(0, i.at - now))} from now (${fmtWhen(i.at)}) @${i.by}\n   ${displayText(i).slice(0, 120)}`);
        return B.send(sock, msg, sender, `⏰ *Pending reminders (${mine.length})*\n${lines.join("\n")}\n\nCancel: .reminder cancel <id>`);
    }

    if (sub === "cancel" || sub === "delete" || sub === "remove") {
        const id = String(args[1] || "").trim();
        if (!id) return B.send(sock, msg, sender, "Usage: .reminder cancel <id>\nTo see the IDs: .reminder list");
        const item = bucket[id];
        if (!item || item.chat !== sender) return B.send(sock, msg, sender, `❌ ID \`${id}\` was not found in this chat. Check with .reminder list.`);
        if (item.by !== B.userKey(msg, sender) && String(sender).endsWith("@g.us") && !(await B.isAdmin(sock, msg, sender).catch(() => false))) {
            return B.send(sock, msg, sender, "⛔ This is someone else's reminder — only they or a group admin can cancel it.");
        }
        delete bucket[id];
        B.saveState();
        return B.send(sock, msg, sender, `🗑️ Reminder cancelled (\`${id}\`): ${displayText(item).slice(0, 120)}`);
    }

    const parsed = parseArgs(args);
    if (!parsed) return B.send(sock, msg, sender, `❌ I did not understand that duration, friend. Example: .reminder 10m Drink water\n${USAGE}`);
    const text = parsed.rest.join(" ").trim();
    if (!text) return B.send(sock, msg, sender, "❌ Write the reminder text too, friend. Example: .reminder 10m Drink water");
    if (text.length > MAX_TEXT) return B.send(sock, msg, sender, `❌ That text is too long (${text.length}/${MAX_TEXT} characters).`);
    if (parsed.ms > MAX_MS) return B.send(sock, msg, sender, "❌ You can set a reminder for a maximum of 30 days, friend.");
    const pending = Object.values(bucket).filter((i) => i && i.chat === sender).length;
    if (pending >= MAX_PER_CHAT) return B.send(sock, msg, sender, `❌ This chat already has ${MAX_PER_CHAT} reminders. Cancel some first.`);

    const by = B.userKey(msg, sender);
    const id = newId(bucket);
    const at = Date.now() + parsed.ms;
    bucket[id] = { id, chat: sender, text: `@${by} ${text}`, at, by };
    B.saveState();
    if (!bucket[id]) return B.send(sock, msg, sender, "❌ The reminder could not be saved, friend — please try again.");
    return B.send(sock, msg, sender,
        `✅ Reminder set! In about *${fmtDur(parsed.ms)}* (${fmtWhen(at)}) I will tag you and remind you:\n\n⏰ ${text}\n\nID: \`${id}\` — cancel: .reminder cancel ${id}`);
});
