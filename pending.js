// pending.js — pending owner-approval requests for sensitive group actions.
//
// When a non-owner asks the bot to do something sensitive (change the
// group DP), the bot does NOT do it. It stores the
// request here and tags the owner, asking for permission. The owner
// approves with ".approve" (or "gay approve karo") and the bot then
// runs the stored action. Stored in data/pending.json so requests
// survive restarts. Only the owner can approve.

const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const PENDING_FILE = path.join(DATA_DIR, "pending.json");

function loadPending() {
    try {
        if (fs.existsSync(PENDING_FILE)) {
            const data = JSON.parse(fs.readFileSync(PENDING_FILE, "utf8"));
            if (data && Array.isArray(data.requests)) return data.requests;
        }
    } catch (e) {
        console.error("[pending] Error reading pending.json:", e.message);
    }
    return [];
}

function savePending(list) {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(PENDING_FILE, JSON.stringify({ requests: list }, null, 2), "utf8");
    } catch (e) {
        console.error("[pending] Error writing pending.json:", e.message);
    }
}

// The owner's JID (from OWNER_NUMBER env or config.bot.ownerNumber).
function ownerJid() {
    const num = (process.env.OWNER_NUMBER || "").trim();
    if (num) return `${num}@s.whatsapp.net`;
    try {
        const config = require("./config.json");
        const owner = (config.bot && config.bot.ownerNumber) || "";
        return owner ? `${owner}@s.whatsapp.net` : "";
    } catch (_e) {
        return "";
    }
}

// True when the message came from the owner (group: msg.key.participant;
// the bot's own messages also count as owner). Matches bigPack.isOwner:
// CLEAR_NUMBERS (default the owner's Hope number) + OWNER_NUMBER/config,
// checking participantAlt/participantPn too (LID addressing).
function isOwner(msg, sender) {
    if (msg.key && msg.key.fromMe) return true;
    const allowed = (process.env.CLEAR_NUMBERS || "")
        .split(",").map((x) => x.replace(/\D/g, "")).filter(Boolean);
    const oj = ownerJid();
    if (oj) allowed.push(oj.split("@")[0].replace(/\D/g, ""));
    const key = msg.key || {};
    for (const cand of [key.participant, key.participantAlt, key.participantPn, sender]) {
        if (!cand) continue;
        const d = String(cand).split("@")[0].split(":")[0].replace(/\D/g, "");
        if (d && allowed.includes(d)) return true;
    }
    return false;
}

// Add a request. Returns the stored request.
// action: "setdp", value: the image URL or "file:<path>",
// groupJid, requestedBy (name), requestedByJid.
function addRequest(action, value, groupJid, requestedBy, requestedByJid) {
    const list = loadPending();
    const req = {
        id: Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36),
        action,
        value: String(value || ""),
        groupJid,
        requestedBy: requestedBy || "",
        requestedByJid: requestedByJid || "",
        createdAt: new Date().toISOString(),
    };
    list.push(req);
    savePending(list);
    return req;
}

// The most recent pending request for a group (or null).
function latestPending(groupJid) {
    const list = loadPending().filter((r) => !groupJid || r.groupJid === groupJid);
    return list.length ? list[list.length - 1] : null;
}

// All pending requests for a group.
function listPending(groupJid) {
    return loadPending().filter((r) => !groupJid || r.groupJid === groupJid);
}

// Remove a request by id. Returns true when removed.
function removeRequest(id) {
    const list = loadPending();
    const next = list.filter((r) => r.id !== id);
    if (next.length === list.length) return false;
    savePending(next);
    return true;
}

module.exports = { addRequest, latestPending, listPending, removeRequest, loadPending, ownerJid, isOwner };
