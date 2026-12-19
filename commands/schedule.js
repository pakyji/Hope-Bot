// schedule.js — .schedule <duration> <message> | .schedule list | .schedule cancel <id>
// Stored in bucket('schedules') as {id, chat, text, at, by}; the integrator
// timer (utils/autoFeatures.js, 20s poll) sends due messages to the chat.
const B = require("../utils/bigPack");

const MAX_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_PER_CHAT = 50;
const MAX_TEXT = 1000;
const UNIT_MS = { s: 1000, m: 60000, h: 3600000 };
const UNIT_RE = /(\d+(?:\.\d+)?)(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)/gi;

// Parse a duration token like "30s", "10m", "2h" or compound "1h30m".
// Also accepts split form ("10", "m") via parseArgs below. Returns ms or null.
function parseDurationToken(token) {
    const t = String(token || "").trim().toLowerCase();
    if (!t) return null;
    let ms = 0, consumed = 0, m;
    UNIT_RE.lastIndex = 0;
    while ((m = UNIT_RE.exec(t)) !== null) {
        if (m.index !== consumed) return null; // gap = garbage in token
        consumed += m[0].length;
        ms += parseFloat(m[1]) * UNIT_MS[m[2][0]];
    }
    if (!consumed || consumed !== t.length || !(ms > 0)) return null;
    return Math.round(ms);
}

// Pull the duration off the front of args. Returns {ms, rest} or null.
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

const USAGE = "📅 *Schedule*\n" +
    "• .schedule 10m <message> — the message will be sent after 10 minutes\n" +
    "• .schedule 2h <message> / .schedule 30s <message> / .schedule 1h30m <message>\n" +
    "• .schedule list — pending messages\n" +
    "• .schedule cancel <id> — cancel it";

module.exports = B.safe("schedule", "Owner only: schedule a message. Usage: .schedule 10m <message> | list | cancel <id>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const bucket = B.bucket("schedules");
    const sub = String(args[0] || "").toLowerCase();

    if (!args.length || sub === "help") return B.send(sock, msg, sender, USAGE);

    if (sub === "list") {
        const mine = Object.values(bucket)
            .filter((i) => i && i.chat === sender)
            .sort((a, b) => a.at - b.at);
        if (!mine.length) return B.send(sock, msg, sender, "📅 There are no scheduled messages in this chat.");
        const now = Date.now();
        const lines = mine.map((i) =>
            `• \`${i.id}\` — ${fmtDur(Math.max(0, i.at - now))} from now (${fmtWhen(i.at)})\n   ${String(i.text).slice(0, 120)}`);
        return B.send(sock, msg, sender, `📅 *Scheduled messages (${mine.length})*\n${lines.join("\n")}\n\nCancel: .schedule cancel <id>`);
    }

    if (sub === "cancel" || sub === "delete" || sub === "remove") {
        const id = String(args[1] || "").trim();
        if (!id) return B.send(sock, msg, sender, "Usage: .schedule cancel <id>\nTo see the IDs: .schedule list");
        const item = bucket[id];
        if (!item || item.chat !== sender) return B.send(sock, msg, sender, `❌ ID \`${id}\` was not found in this chat. Check with .schedule list.`);
        if (item.by !== B.userKey(msg, sender) && String(sender).endsWith("@g.us") && !(await B.isAdmin(sock, msg, sender).catch(() => false))) {
            return B.send(sock, msg, sender, "⛔ This scheduled message belongs to someone else — only they or a group admin can cancel it.");
        }
        delete bucket[id];
        B.saveState();
        return B.send(sock, msg, sender, `🗑️ Scheduled message cancelled (\`${id}\`): ${String(item.text).slice(0, 120)}`);
    }

    const parsed = parseArgs(args);
    if (!parsed) return B.send(sock, msg, sender, `❌ I could not understand that duration. Example: .schedule 10m Hello everyone\n${USAGE}`);
    const text = parsed.rest.join(" ").trim();
    if (!text) return B.send(sock, msg, sender, "❌ Please include a message too. Example: .schedule 10m Start the meeting");
    if (text.length > MAX_TEXT) return B.send(sock, msg, sender, `❌ Message is too long (${text.length}/${MAX_TEXT} characters).`);
    if (parsed.ms > MAX_MS) return B.send(sock, msg, sender, "❌ You can schedule up to 30 days ahead at most.");
    const pending = Object.values(bucket).filter((i) => i && i.chat === sender).length;
    if (pending >= MAX_PER_CHAT) return B.send(sock, msg, sender, `❌ This chat already has ${MAX_PER_CHAT} scheduled messages. Cancel some first.`);

    const id = newId(bucket);
    const at = Date.now() + parsed.ms;
    bucket[id] = { id, chat: sender, text, at, by: B.userKey(msg, sender) };
    B.saveState();
    if (!bucket[id]) return B.send(sock, msg, sender, "❌ Could not save the schedule, please try again.");
    return B.send(sock, msg, sender,
        `✅ Scheduled! In about *${fmtDur(parsed.ms)}* (${fmtWhen(at)}) this message will be sent:\n\n📢 ${text}\n\nID: \`${id}\` — cancel: .schedule cancel ${id}`);
});
