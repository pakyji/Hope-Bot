// keyGroup.js — the private KEY group (owner order 2026-12-17:
// "Add hui but chat se delete ni hui"). In DM WhatsApp only lets the
// original sender delete-for-everyone, so the bot can never remove
// the owner's .addkey message from the owner's phone there. In a
// group where the bot is ADMIN it can delete others' messages for
// everyone — so the owner designates a 2-person group (owner + bot
// only) with .setkeygroup, and .addkey/.removekey are allowed there
// with immediate admin delete. State persists in utils/keyGroup.json
// across restarts (like mainGroup.json). JID is never logged/printed.
const fs = require("node:fs");
const path = require("node:path");

const STATE_PATH = process.env.KEY_GROUP_STATE_PATH || path.join(__dirname, "keyGroup.json");

function validGroupJid(jid) {
    return typeof jid === "string" && /^\d+(-\d+)?@g\.us$/.test(jid.trim());
}

function readState() {
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && validGroupJid(s.jid)) return { jid: s.jid.trim(), setAt: s.setAt || null };
    } catch (_e) {}
    return null;
}

function getKeyGroupJid() {
    const s = readState();
    return s ? s.jid : "";
}

function isKeyGroupSet() {
    return Boolean(readState());
}

function isKeyGroup(jid) {
    const cur = getKeyGroupJid();
    return Boolean(cur) && cur === String(jid || "").trim();
}

function setKeyGroupJid(jid) {
    if (!validGroupJid(jid)) throw new Error("not a group JID");
    const data = { jid: jid.trim(), setAt: new Date().toISOString() };
    fs.writeFileSync(`${STATE_PATH}.tmp`, JSON.stringify(data));
    fs.renameSync(`${STATE_PATH}.tmp`, STATE_PATH);
    return data;
}

function clearKeyGroup() {
    try { fs.unlinkSync(STATE_PATH); } catch (_e) {}
}

function digits(v) {
    return String(v || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

function myNumbers(sock) {
    const nums = new Set();
    const owner = digits(process.env.OWNER_NUMBER || "");
    if (owner) nums.add(owner);
    if (sock && sock.user) {
        if (sock.user.id) nums.add(digits(sock.user.id));
        if (sock.user.lid) nums.add(digits(sock.user.lid));
    }
    return nums;
}

function isBotParticipant(p, sock) {
    if (!p) return false;
    const mine = myNumbers(sock);
    if (!mine.size) return false;
    return [p.id, p.jid, p.lid, p.phoneNumber].some((f) => f && mine.has(digits(f)));
}

// Inspect a group for key-group safety. Fail-closed: metadata error
// or unknown bot admin status never counts as safe.
// Returns { metaOk, count, botAdmin, tooMany } — count is null when
// metadata could not be read. tooMany = more than owner + bot.
async function inspectKeyGroup(sock, jid) {
    try {
        const meta = await sock.groupMetadata(jid);
        const participants = (meta && meta.participants) || [];
        if (!participants.length) return { metaOk: false, count: null, botAdmin: false, tooMany: false };
        const me = participants.find((p) => isBotParticipant(p, sock));
        const botAdmin = Boolean(me && (me.admin === "admin" || me.admin === "superadmin"));
        return { metaOk: true, count: participants.length, botAdmin, tooMany: participants.length > 2 };
    } catch (_e) {
        return { metaOk: false, count: null, botAdmin: false, tooMany: false };
    }
}

module.exports = {
    getKeyGroupJid, setKeyGroupJid, clearKeyGroup,
    isKeyGroupSet, isKeyGroup, inspectKeyGroup, validGroupJid, STATE_PATH,
};
