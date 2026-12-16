// .admins — List the group's admins (superadmin/owner marked), mentioning them.
// Usage: .admins
const B = require("../utils/bigPack");

module.exports = B.safe(
    "admins",
    "List group admins. Usage: .admins",
    async (sock, msg, sender) => {
        if (!String(sender).endsWith("@g.us")) {
            return B.send(sock, msg, sender, "This command only works in a group, friend.");
        }
        const meta = await B.groupMeta(sock, sender);
        if (!meta) return B.send(sock, msg, sender, "❌ Couldn't get group info, friend — try again.");
        const participants = meta.participants || [];
        const admins = participants.filter(
            (p) => p.id && (p.admin === "admin" || p.admin === "superadmin")
        );
        if (!admins.length) return B.send(sock, msg, sender, "No admins found in this group.");
        // Superadmin(s) first, then regular admins.
        admins.sort((a, b) => (a.admin === "superadmin" ? 0 : 1) - (b.admin === "superadmin" ? 0 : 1));
        const lines = admins.map(
            (a) => `• @${B.digits(a.phoneNumber || a.id)}${a.admin === "superadmin" ? " 👑 (super admin)" : ""}`
        );
        const text =
            `🛡️ *${meta.subject || "Group"} — Admins (${admins.length}/${participants.length} members)*\n\n` +
            lines.join("\n");
        await sock.sendMessage(sender, { text, mentions: admins.map((a) => a.id) }, { quoted: msg });
    }
);
