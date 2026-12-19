// .tagadmin — Mention all group admins (visible tags), with an optional note.
// Usage: .tagadmin [message]
const B = require("../utils/bigPack");

module.exports = B.safe(
    "tagadmin",
    "Tag all group admins. Usage: .tagadmin [message]",
    async (sock, msg, sender, args) => {
        if (!String(sender).endsWith("@g.us")) {
            return B.send(sock, msg, sender, "This command only works in a group, friend.");
        }
        const meta = await B.groupMeta(sock, sender);
        const admins = ((meta && meta.participants) || []).filter(
            (p) => p.id && (p.admin === "admin" || p.admin === "superadmin")
        );
        if (!admins.length) {
            return B.send(sock, msg, sender, "❌ Could not find this group's admins, friend.");
        }
        const note = args.join(" ").trim();
        const tags = admins.map((a) => `@${B.digits(a.phoneNumber || a.id)}`).join(" ");
        const text = note ? `🛡️ Admins, attention:\n${note}\n\n${tags}` : `🛡️ Tagging the admins:\n\n${tags}`;
        await sock.sendMessage(sender, { text, mentions: admins.map((a) => a.id) }, { quoted: msg });
    }
);
