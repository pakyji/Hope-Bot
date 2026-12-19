// .restore — owner only: quote/reply a .backup JSON document with .restore.
// Honest scope: ONLY group settings are restored (via setGroupSetting).
// bigState, auth/session and secrets are never restored from a chat file.
const B = require("../utils/bigPack");

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_GROUPS = 500;
const MAX_KEYS_PER_GROUP = 50;
const SECRET_KEY = /(secret|token|password|passwd|api[_-]?key|auth|cookie|credential|session|private|nppso|pin\b)/i;
const JID_RE = /^[\d][\d-]*@(g\.us|s\.whatsapp\.net|lid)$/;

const INSTRUCTIONS =
    "♻️ *How to restore*\n" +
    "1. First get the JSON file with .backup (or send an old backup file here).\n" +
    "2. Quote/reply to that document and write: .restore\n\n" +
    "ℹ️ Only *group settings* are restored. Bot state (bigState), " +
    "login/auth and secrets are NOT restored from a chat file — for safety.";

function unwrap(message) {
    let m = message || {};
    for (let i = 0; i < 5; i++) {
        if (m.ephemeralMessage && m.ephemeralMessage.message) m = m.ephemeralMessage.message;
        else if (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message) m = m.documentWithCaptionMessage.message;
        else if (m.viewOnceMessage && m.viewOnceMessage.message) m = m.viewOnceMessage.message;
        else break;
    }
    return m;
}

module.exports = B.safe(
    "restore",
    "Owner only: restore group settings from a quoted .backup JSON. Usage: reply to backup file with .restore",
    async (sock, msg, sender) => {
        if (!(await B.requireOwner(sock, msg, sender))) return;

        const quoted = B.quotedMessage(msg);
        if (!quoted) return B.send(sock, msg, sender, INSTRUCTIONS);
        const doc = unwrap(quoted.message).documentMessage;
        if (!doc) {
            return B.send(sock, msg, sender,
                `❌ This quoted message is not a document, friend.\n\n${INSTRUCTIONS}`);
        }

        let buf;
        try {
            buf = await B.downloadQuoted(sock, msg);
        } catch (_e) {
            return B.send(sock, msg, sender, "❌ The document did not download, friend — please try again.");
        }
        if (!buf || !buf.length) return B.send(sock, msg, sender, "❌ The document is empty, friend.");
        if (buf.length > MAX_BYTES) {
            return B.send(sock, msg, sender, `❌ The file is too large (max ${MAX_BYTES / 1048576} MB).`);
        }

        let payload;
        try {
            payload = JSON.parse(buf.toString("utf8"));
        } catch (_e) {
            return B.send(sock, msg, sender, "❌ This is not valid JSON, friend — quote the .backup file itself.");
        }

        // Accept the .backup wrapper ({settings:{...}}) or a raw settings object.
        const settings = (payload && typeof payload === "object" && payload.settings && typeof payload.settings === "object")
            ? payload.settings
            : payload;
        if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
            return B.send(sock, msg, sender, "❌ No settings were found in the backup, friend.");
        }

        let groupsDone = 0, keysDone = 0, skipped = 0;
        for (const [groupId, groupSettings] of Object.entries(settings)) {
            if (groupsDone >= MAX_GROUPS) { skipped++; continue; }
            if (!JID_RE.test(groupId) || !groupSettings || typeof groupSettings !== "object" || Array.isArray(groupSettings)) {
                skipped++;
                continue;
            }
            let applied = 0;
            for (const [key, value] of Object.entries(groupSettings)) {
                if (applied >= MAX_KEYS_PER_GROUP) break;
                if (SECRET_KEY.test(key)) { skipped++; continue; }
                // Only plain setting values — no nested objects/arrays.
                const ok = typeof value === "boolean" || typeof value === "number" ||
                    (typeof value === "string" && value.length <= 200);
                if (!ok) { skipped++; continue; }
                B.setGroupSetting(groupId, key, value);
                applied++;
                keysDone++;
            }
            if (applied) groupsDone++;
            else skipped++;
        }

        if (!keysDone) {
            return B.send(sock, msg, sender,
                "❌ Nothing was restored — no valid group settings were found in the backup.");
        }
        return B.send(sock, msg, sender,
            `✅ Restore complete, friend.\n• Groups: ${groupsDone}\n• Settings applied: ${keysDone}` +
            (skipped ? `\n• Skipped (invalid/secret/nested): ${skipped}` : "") +
            `\nℹ️ bigState/auth/secrets were not restored (for safety).`);
    }
);
