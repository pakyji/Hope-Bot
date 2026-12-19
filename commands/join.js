// .join <invite link> — owner only. Bot joins the WhatsApp group from
// the invite link. Usage: .join https://chat.whatsapp.com/XXXX
const B = require("../utils/bigPack");

module.exports = B.safe("join", "Join a WhatsApp group from an invite link (owner only). Usage: .join <invite link>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const text = (args || []).join(" ").trim();
    const m = text.match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{20,24})/) || text.match(/^([A-Za-z0-9]{20,24})$/);
    if (!m) {
        return B.send(sock, msg, sender, "Usage: .join <invite link>");
    }
    try {
        const _jid = await sock.groupAcceptInvite(m[1]);
        await B.send(sock, msg, sender, "✅ Joined.");
    } catch (e) {
        const why = String((e && e.message) || e || "");
        if (/already|participant|member/i.test(why)) {
            await B.send(sock, msg, sender, "ℹ️ Already joined.");
        } else {
            await B.send(sock, msg, sender, "❌ Could not join.");
        }
    }
});
