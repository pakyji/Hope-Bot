// .join <invite link> — owner only. Bot joins the WhatsApp group from
// the invite link. Usage: .join https://chat.whatsapp.com/XXXX
const B = require("../utils/bigPack");

module.exports = B.safe("join", "Join a WhatsApp group from an invite link (owner only). Usage: .join <invite link>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const text = (args || []).join(" ").trim();
    const m = text.match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{20,24})/) || text.match(/^([A-Za-z0-9]{20,24})$/);
    if (!m) {
        return B.send(sock, msg, sender, "Usage: .join <invite link>\nExample: .join https://chat.whatsapp.com/xxxxxxxxxxxxxxxxxxxxxx");
    }
    try {
        const jid = await sock.groupAcceptInvite(m[1]);
        let name = "";
        try {
            const meta = jid ? await sock.groupMetadata(jid) : null;
            if (meta && meta.subject) name = " \"" + meta.subject + "\"";
        } catch (e) {}
        await B.send(sock, msg, sender, "✅ Joined the group" + name + ".\n\nTo make it the main group (bridge relays + logs), open that group and type:\n.setmain");
    } catch (e) {
        const why = String((e && e.message) || e || "");
        if (/already|participant|member/i.test(why)) {
            await B.send(sock, msg, sender, "ℹ️ I am already in that group.\n\nTo make it the main group, open that group and type:\n.setmain");
        } else {
            await B.send(sock, msg, sender, "❌ Could not join that group. The invite link may be expired or revoked — send a fresh link and try again.");
        }
    }
});
