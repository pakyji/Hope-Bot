// sessionNotify.js — count-only alert when a SESSION_ID is issued.
//
// qrSession calls notifySessionIssued() after a successful pairing.
// The alert goes to the main group with ONLY a daily count — never a
// phone number, never the SESSION_ID. The main bot socket is
// registered by psBridge (setSock) because qrSession runs its own
// temporary pairing socket.
const fs = require("node:fs");
const path = require("node:path");
const { getMainGroupJid } = require("./mainGroup");

const STATE_PATH = process.env.SESSION_NOTIFY_STATE_PATH || path.join(__dirname, "sessionNotify.json");
let sockRef = null;

function setSock(sock) { sockRef = sock; }

function today() { return new Date().toISOString().slice(0, 10); }

function readState() {
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && s.date === today() && Number.isFinite(s.count)) return s;
    } catch (_e) {}
    return { date: today(), count: 0, total: 0 };
}

function bump() {
    const s = readState();
    let total = s.total || 0;
    if (s.date !== today()) { /* readState already reset count */ }
    try {
        const raw = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (raw && Number.isFinite(raw.total)) total = raw.total;
    } catch (_e) {}
    const next = { date: today(), count: s.count + 1, total: total + 1 };
    try {
        fs.writeFileSync(`${STATE_PATH}.tmp`, JSON.stringify(next));
        fs.renameSync(`${STATE_PATH}.tmp`, STATE_PATH);
    } catch (_e) {}
    return next;
}

async function notifySessionIssued() {
    const s = bump();
    const text = `🔑 *New Hope Bot session issued*\nToday: ${s.count} · Total: ${s.total}`;
    console.log(`[sessionNotify] session issued, today=${s.count} total=${s.total}`);
    if (!sockRef) return { sent: false, count: s.count, total: s.total };
    const jid = getMainGroupJid();
    if (!jid) return { sent: false, count: s.count, total: s.total };
    try { await sockRef.sendMessage(jid, { text }); return { sent: true, count: s.count, total: s.total }; }
    catch (e) { console.error("[sessionNotify] send failed:", e.message); return { sent: false, count: s.count, total: s.total }; }
}

module.exports = { notifySessionIssued, setSock, _state: readState };
