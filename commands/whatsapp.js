const B = require("../utils/bigPack");
module.exports = B.safe("whatsapp", "WhatsApp chat info", async (sock, msg, sender) => {
    const meta = await B.groupMeta(sock, sender);
    if (meta) return B.send(sock, msg, sender, `💬 *${meta.subject}*\nMembers: ${(meta.participants||[]).length}\nAdmins: ${(meta.participants||[]).filter(p=>p.admin).length}`);
    return B.send(sock, msg, sender, "💬 This is a private chat. In a group, .whatsapp gives group info; .groupinfo works too.");
});
