// .groupinfo — Show the group's subject, description, member count, admins, owner.
// Usage: .groupinfo  (also: .desc, .info)
// Only works in groups.

module.exports = {
    name: "groupinfo",
    description: "Show group description, members and admins. Usage: .groupinfo",
    async execute(sock, msg, sender, _args) {
        if (!sender.endsWith("@g.us")) {
            return await sock.sendMessage(sender, {
                text: "This command only works in a group."
            }, { quoted: msg });
        }

        try {
            const metadata = await sock.groupMetadata(sender);
            const participants = metadata.participants || [];
            const admins = participants.filter(p => p.admin === "admin" || p.admin === "superadmin");
            const adminList = admins.map(a => `• @${a.id.split("@")[0]}`).join("\n") || "No admins found";
            const created = metadata.creation ? new Date(metadata.creation * 1000).toLocaleDateString("en-GB") : "Unknown";

            const text =
                `👥 *Group Info*\n\n` +
                `📌 Name: ${metadata.subject || "—"}\n` +
                `📝 Description: ${metadata.desc || "No description"}\n\n` +
                `👤 Members: ${participants.length}\n` +
                `🛡️ Admins (${admins.length}):\n${adminList}\n\n` +
                `📅 Created: ${created}\n` +
                `🆔 Group ID: ${sender}`;

            await sock.sendMessage(sender, {
                text,
                mentions: admins.map(a => a.id)
            }, { quoted: msg });
        } catch (error) {
            console.error("[groupinfo] Error:", error);
            await sock.sendMessage(sender, {
                text: "Could not get the group info. Please try again."
            }, { quoted: msg });
        }
    }
};
