// warnings.js — show warns for a member, or the whole group list.
// Storage: bucket('warns')[groupJid][targetJid] = count (number)
const B = require("../utils/bigPack");

const LIMIT = 3;

function normalize(jid) {
    return String(jid || "").replace(/:\d+@/, "@");
}

function countFor(group, target) {
    if (group[target] !== undefined) return Number(group[target]) || 0;
    // Fall back to a digits match (lid / device-suffix variations)
    const d = B.digits(target);
    for (const k of Object.keys(group)) {
        if (B.digits(k) === d) return Number(group[k]) || 0;
    }
    return 0;
}

async function sendMentions(sock, msg, sender, text, mentions) {
    try {
        return await sock.sendMessage(sender, { text, mentions }, { quoted: msg });
    } catch (_e) {
        return B.send(sock, msg, sender, text);
    }
}

module.exports = B.safe("warnings", "View warns — .warnings @user, or the full list with no target", async (sock, msg, sender, args) => {
    if (!String(sender).endsWith("@g.us")) {
        return B.send(sock, msg, sender, "⚠️ Warns only exist in groups; run this command in a group.");
    }
    const warns = B.bucket("warns");
    const group = (warns[sender] && typeof warns[sender] === "object") ? warns[sender] : {};

    const targets = [...new Set(B.targetJids(msg, args).map(normalize))].filter((t) => t && !t.endsWith("@g.us"));
    if (targets.length) {
        const lines = targets.map((t) => {
            const c = countFor(group, t);
            return c
                ? `⚠️ @${B.digits(t)}: *${c}/${LIMIT}* warns${c >= LIMIT ? " 🚨 limit reached!" : ""}`
                : `✅ @${B.digits(t)}: no warns, clean record.`;
        });
        return sendMentions(sock, msg, sender, lines.join("\n"), targets);
    }

    const entries = Object.entries(group)
        .map(([jid, c]) => [jid, Number(c) || 0])
        .filter(([, c]) => c > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 50);
    if (!entries.length) {
        return B.send(sock, msg, sender, "✅ Nobody in this group has been warned yet. Everyone is well behaved!");
    }
    const lines = entries.map(([jid, c], i) => `${i + 1}. @${B.digits(jid)} — *${c}/${LIMIT}*${c >= LIMIT ? " 🚨" : ""}`);
    return sendMentions(
        sock, msg, sender,
        `⚠️ *Group warnings* (${entries.length})\n${lines.join("\n")}\n\n${LIMIT} warns = admin action.`,
        entries.map(([jid]) => normalize(jid))
    );
});
