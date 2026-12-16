// mainGroup.js — the MAIN WhatsApp group: bridge relay messages and
// bot logs/notifications land here. Owner sets it with .setmain inside
// the group; the choice persists in utils/mainGroup.json across
// restarts. When no main group is set, the env group
// (SYNDICATE_GROUP_JID / WA_SYNDICATE_JID) is the fallback.
// Normal bot behaviour (commands, replies, per-group features) is
// NOT affected — this only picks the relay/log target.
const fs = require("fs");
const path = require("path");

const STATE_PATH = process.env.MAIN_GROUP_STATE_PATH || path.join(__dirname, "mainGroup.json");

function validGroupJid(jid) {
    return typeof jid === "string" && /^\d+(-\d+)?@g\.us$/.test(jid.trim());
}

function readState() {
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && validGroupJid(s.jid)) return { jid: s.jid.trim(), setAt: s.setAt || null };
    } catch (e) {}
    return null;
}

function envFallbackJid() {
    const jid = String(process.env.SYNDICATE_GROUP_JID || process.env.WA_SYNDICATE_JID || "").trim();
    return validGroupJid(jid) ? jid : "";
}

// Current relay/log target. Read fresh every call so .setmain takes
// effect immediately, no restart needed.
function getMainGroupJid() {
    const s = readState();
    if (s) return s.jid;
    return envFallbackJid();
}

function isMainGroupSet() {
    return Boolean(readState());
}

function setMainGroupJid(jid) {
    if (!validGroupJid(jid)) throw new Error("not a group JID");
    const data = { jid: jid.trim(), setAt: new Date().toISOString() };
    fs.writeFileSync(STATE_PATH + ".tmp", JSON.stringify(data));
    fs.renameSync(STATE_PATH + ".tmp", STATE_PATH);
    return data;
}

function clearMainGroup() {
    try { fs.unlinkSync(STATE_PATH); } catch (e) {}
}

module.exports = { getMainGroupJid, setMainGroupJid, clearMainGroup, isMainGroupSet, validGroupJid, STATE_PATH };
