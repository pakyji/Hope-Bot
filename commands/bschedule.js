// bschedule.js — .bschedule <time> <target> <message>: schedule a
// bridge message (owner only). Targets: all, t, t2, t3, d, ps.
// Time uses the .schedule pattern: 30s, 10m, 2h, 1h30m.
//   .bschedule 10m all Game starts soon
//   .bschedule 2h t Meeting moved to tomorrow
//   .bschedule list | .bschedule cancel <id>
// Schedules persist in utils/bscheduleState.json (override with
// BSCHEDULE_STATE_PATH) and survive restarts: a poll timer started on
// module load fires due items through utils/bridgeSend.sendToBridge,
// then confirms privately to the owner when a socket is available
// (owner JID from pending.ownerJid() config/env — never hardcoded).
// Coordinator note: call attachSock(sock) after connect so fire-time
// confirmations also work before the first .bschedule command.
const fs = require("fs");
const path = require("path");
const B = require("../utils/bigPack");
const bridgeSend = require("../utils/bridgeSend");

const STATE_PATH = process.env.BSCHEDULE_STATE_PATH ||
    path.join(__dirname, "..", "utils", "bscheduleState.json");
const MAX_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, same as .schedule
const MAX_PENDING = 50;
const TEXT_CAP = bridgeSend.TEXT_CAP || 900;
const TARGETS = ["all", "t", "t2", "t3", "d", "ps"];
const TARGET_ALIASES = { telegram: "t", telegram2: "t2", telegram3: "t3", discord: "d" };
const UNIT_MS = { s: 1000, m: 60000, h: 3600000 };
const UNIT_RE = /(\d+(?:\.\d+)?)(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)/gi;

let items = null; // null = not loaded
let sockRef = null;
let firing = false;
let sendOverride = null; // test hook only

function load() {
    if (items !== null) return items;
    items = [];
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && Array.isArray(s.items)) {
            items = s.items.filter((i) => i && i.id && TARGETS.includes(i.target) &&
                typeof i.text === "string" && Number.isFinite(i.at));
        }
    } catch (e) { /* missing/corrupt state = no schedules, never crash */ }
    return items;
}

function save() {
    try {
        const tmp = STATE_PATH + ".tmp-" + process.pid;
        fs.writeFileSync(tmp, JSON.stringify({ items: load() }, null, 1) + "\n");
        fs.renameSync(tmp, STATE_PATH);
        return true;
    } catch (e) {
        console.error("[bschedule] could not save schedules:", e.message);
        return false;
    }
}

function pendingCount() { return load().length; }
function listPending() { return load().slice().sort((a, b) => a.at - b.at); }

// Same duration parsing as commands/schedule.js.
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
    if (d) parts.push(d + "d");
    if (h) parts.push(h + "h");
    if (m) parts.push(m + "m");
    if (sec && !d && !h) parts.push(sec + "s");
    return parts.join(" ") || "0s";
}

function fmtWhen(at) {
    try {
        return new Date(at).toLocaleString("en-GB", {
            timeZone: process.env.TIMEZONE || "UTC", day: "2-digit", month: "short",
            hour: "2-digit", minute: "2-digit", hour12: false,
        });
    } catch (e) { return new Date(at).toISOString(); }
}

function ownerJid() {
    try {
        const jid = require("../pending").ownerJid();
        if (jid) return jid;
    } catch (e) { /* fall through */ }
    const first = String(process.env.CLEAR_NUMBERS || "").split(",")[0].replace(/\D/g, "");
    return first ? first + "@s.whatsapp.net" : "";
}

function formatResults(results) {
    return (results || []).map((r) => r.ok
        ? "✅ " + r.label + ": sent"
        : (/^skipped/i.test(r.error || "") ? "⏭️ " : "❌ ") + r.label + ": " + (r.error || "failed")
    ).join("\n");
}

async function fireDue(now) {
    if (firing) return [];
    firing = true;
    const fired = [];
    try {
        const due = load().filter((i) => i.at <= (now || Date.now()));
        for (const item of due) {
            // Remove + persist before sending so a restart cannot double-send.
            items = load().filter((i) => i.id !== item.id);
            save();
            let results;
            try {
                const send = sendOverride || bridgeSend.sendToBridge;
                results = await send(item.target, item.text);
            } catch (e) {
                results = [{ target: item.target, label: item.target, ok: false, error: String(e && e.message || "send failed").slice(0, 200) }];
            }
            fired.push({ item, results });
            console.log("[bschedule] fired " + item.id + " -> " + item.target +
                " (" + results.filter((r) => r.ok).length + "/" + results.length + " sent)");
            if (sockRef) {
                const dest = ownerJid() || item.chat || "";
                if (dest) {
                    const text = "📅 *Scheduled bridge message sent* (" + item.target + ")\n" +
                        item.text.slice(0, 300) + "\n" + formatResults(results);
                    await sockRef.sendMessage(dest, { text }).catch(() => {});
                }
            }
        }
    } finally {
        firing = false;
    }
    return fired;
}

// Poll for due items; unref so it never keeps a test/process alive.
const timer = setInterval(() => { fireDue().catch(() => {}); }, 15000);
if (timer.unref) timer.unref();

const USAGE = "📅 *Bridge schedule* (owner only)\n" +
    "• .bschedule 10m all <message> — send to all bridges in 10 minutes\n" +
    "• .bschedule 2h t <message> / .bschedule 1h30m d <message>\n" +
    "• Targets: all, t, t2, t3, d, ps\n" +
    "• .bschedule list — pending bridge messages\n" +
    "• .bschedule cancel <id> — cancel one";

module.exports = B.safe("bschedule", "Schedule a bridge message (owner only). Usage: .bschedule 10m all <message> | list | cancel <id>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    sockRef = sock;
    const sub = String((args && args[0]) || "").toLowerCase();

    if (!args.length || sub === "help") return B.send(sock, msg, sender, USAGE);

    if (sub === "list") {
        const mine = listPending();
        if (!mine.length) return B.send(sock, msg, sender, "📅 There are no scheduled bridge messages.");
        const now = Date.now();
        const lines = mine.map((i) =>
            "• `" + i.id + "` — " + i.target + ", in " + fmtDur(Math.max(0, i.at - now)) +
            " (" + fmtWhen(i.at) + ")\n   " + String(i.text).slice(0, 120));
        return B.send(sock, msg, sender,
            "📅 *Scheduled bridge messages (" + mine.length + ")*\n" + lines.join("\n") +
            "\n\nCancel: .bschedule cancel <id>");
    }

    if (sub === "cancel" || sub === "delete" || sub === "remove") {
        const id = String((args && args[1]) || "").trim();
        if (!id) return B.send(sock, msg, sender, "Usage: .bschedule cancel <id>\nTo see the IDs: .bschedule list");
        const item = load().find((i) => i.id === id);
        if (!item) return B.send(sock, msg, sender, "❌ ID `" + id + "` was not found. Check with .bschedule list.");
        items = load().filter((i) => i.id !== id);
        save();
        return B.send(sock, msg, sender,
            "🗑️ Scheduled bridge message cancelled (`" + id + "`, " + item.target + "): " + String(item.text).slice(0, 120));
    }

    const parsed = parseArgs(args);
    if (!parsed) return B.send(sock, msg, sender, "❌ I could not understand that duration. Example: .bschedule 10m all Game starts soon\n" + USAGE);
    if (parsed.ms > MAX_MS) return B.send(sock, msg, sender, "❌ You can schedule up to 30 days ahead at most.");
    const rawTarget = String(parsed.rest[0] || "").toLowerCase().replace(/^\./, "");
    const target = TARGET_ALIASES[rawTarget] || rawTarget;
    if (!TARGETS.includes(target)) {
        return B.send(sock, msg, sender, "❌ Unknown target \"" + (parsed.rest[0] || "") + "\". Use one of: all, t, t2, t3, d, ps.\nExample: .bschedule 10m all Game starts soon");
    }
    const text = parsed.rest.slice(1).join(" ").trim();
    if (!text) return B.send(sock, msg, sender, "❌ Please include a message too. Example: .bschedule 10m all Game starts soon");
    if (text.length > TEXT_CAP) return B.send(sock, msg, sender, "❌ Message is too long (" + text.length + "/" + TEXT_CAP + " characters).");
    if (load().length >= MAX_PENDING) return B.send(sock, msg, sender, "❌ There are already " + MAX_PENDING + " scheduled bridge messages. Cancel some first.");

    let id;
    do { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
    while (load().some((i) => i.id === id));
    const at = Date.now() + parsed.ms;
    load().push({ id, target, text, at, createdAt: Date.now(), chat: sender });
    if (!save()) {
        items = load().filter((i) => i.id !== id);
        return B.send(sock, msg, sender, "❌ Could not save the schedule, please try again.");
    }
    return B.send(sock, msg, sender,
        "✅ Scheduled! In about *" + fmtDur(parsed.ms) + "* (" + fmtWhen(at) + ") this will be sent to *" + target + "*:\n\n📢 " + text +
        "\n\nID: `" + id + "` — cancel: .bschedule cancel " + id);
});

// Coordinator/test surface (not user commands).
module.exports.attachSock = (sock) => { sockRef = sock; };
module.exports.pendingCount = pendingCount;
module.exports.listPending = listPending;
module.exports.parseDurationToken = parseDurationToken;
module.exports._fireDue = fireDue;
module.exports._setSendToBridge = (fn) => { sendOverride = fn || null; };
module.exports._setSock = (sock) => { sockRef = sock; };
module.exports._resetForTests = () => { items = null; firing = false; };
