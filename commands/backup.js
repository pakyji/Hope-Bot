// .backup — owner only: send settings.json + bigState as a JSON document.
// Deliberately EXCLUDES auth_info, config, cookies and any secret-like keys,
// so the file is safe to keep/share with yourself. Restore with .restore
// (settings only — see restore.js).
const fs = require("node:fs");
const path = require("node:path");
const B = require("../utils/bigPack");

const MAX_BYTES = 10 * 1024 * 1024;
const SECRET_KEY = /(secret|token|password|passwd|api[_-]?key|auth|cookie|credential|session|private|nppso|pin\b)/i;

// Deep-copy dropping secret-like keys at any depth.
function sanitize(value, depth = 0) {
    if (depth > 12 || value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1));
    const out = {};
    for (const [k, v] of Object.entries(value)) {
        if (SECRET_KEY.test(k)) continue;
        out[k] = sanitize(v, depth + 1);
    }
    return out;
}

module.exports = B.safe(
    "backup",
    "Owner only: download settings + bot state backup (JSON, no secrets). Usage: .backup",
    async (sock, msg, sender) => {
        if (!(await B.requireOwner(sock, msg, sender))) return; if (String(sender).endsWith("@g.us")) return B.send(sock,msg,sender,"Use this command in private chat only.");

        let settings = {};
        try {
            settings = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "settings.json"), "utf8")) || {};
        } catch (_e) { settings = {}; }

        const payload = {
            app: "Hope Bot",
            type: "hope-backup",
            version: 1,
            createdAt: new Date().toISOString(),
            note: "Settings + bigState only. No auth/session/secrets included.",
            settings: sanitize(settings),
            bigState: sanitize(B.state || {}),
        };
        const buf = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
        if (buf.length > MAX_BYTES) {
            return B.send(sock, msg, sender,
                `❌ The backup is too large (${(buf.length / 1048576).toFixed(1)} MB), so the document was not sent.`);
        }

        const stamp = payload.createdAt.slice(0, 16).replace(/[:T]/g, "-");
        const groupCount = Object.keys(payload.settings).length;
        await sock.sendMessage(sender, {
            document: buf,
            mimetype: "application/json",
            fileName: `hope-backup-${stamp}.json`,
            caption:
                `💾 Hope Bot backup (${(buf.length / 1024).toFixed(1)} KB)\n` +
                `• Group settings: ${groupCount}\n` +
                `• Bot state (bigState): included\n` +
                `• Auth/session/secrets: NOT included (safety)\n\n` +
                `Restore: quote/reply to this file and type .restore (only settings will be restored).`,
        }, { quoted: msg });
    }
);
