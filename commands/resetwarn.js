// resetwarn.js — clear a member's warns (admin).
// Storage: bucket('warns')[groupJid][targetJid] = count (number)
const B = require("../utils/bigPack");

function normalize(jid) {
    return String(jid || "").replace(/:\d+@/, "@");
}

async function sendMentions(sock, msg, sender, text, mentions) {
    try {
        return await sock.sendMessage(sender, { text, mentions }, { quoted: msg });
    } catch (_e) {
        return B.send(sock, msg, sender, text);
    }
}

module.exports = B.safe("resetwarn", "Reset a member's warns (admin) — .resetwarn @user", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;

    const targets = [...new Set(B.targetJids(msg, args).map(normalize))].filter((t) => t && !t.endsWith("@g.us"));
    if (!targets.length) {
        return B.send(sock, msg, sender, "♻️ Whose warns should be reset, friend? Write *.resetwarn @user*, or reply to their message.");
    }

    const warns = B.bucket("warns");
    if (!warns[sender] || typeof warns[sender] !== "object") warns[sender] = {};
    const group = warns[sender];

    const lines = [];
    for (const target of targets) {
        // Remove exact key plus any digits-matching variant (lid/device suffix)
        let prev = 0;
        for (const k of Object.keys(group)) {
            if (k === target || B.digits(k) === B.digits(target)) {
                prev = Math.max(prev, Number(group[k]) || 0);
                delete group[k];
            }
        }
        lines.push(prev
            ? `♻️ Reset *${prev}* warn(s) for @${B.digits(target)}. Clean slate!`
            : `✅ @${B.digits(target)} already had no warns.`);
    }
    B.saveState();
    return sendMentions(sock, msg, sender, lines.join("\n"), targets);
});
