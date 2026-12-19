// delete.js — delete the quoted message for everyone (admin in groups).
const B = require("../utils/bigPack");

function quotedKey(sock, msg, sender) {
    const ctx = B.quotedCtx(msg);
    if (!ctx || !ctx.stanzaId) return null;
    const me = sock && sock.user && (sock.user.id || sock.user.lid);
    const fromMe = !!(ctx.participant && me && B.digits(ctx.participant) === B.digits(me));
    const key = {
        remoteJid: (msg.key && msg.key.remoteJid) || sender,
        id: ctx.stanzaId,
        fromMe,
    };
    if (ctx.participant) key.participant = ctx.participant;
    return key;
}

module.exports = B.safe("delete", "Delete the quoted message (admin) — reply with .delete", async (sock, msg, sender) => {
    const key = quotedKey(sock, msg, sender);
    if (!key) return B.send(sock, msg, sender, "🗑️ Reply to the message you want to delete with *.delete*, friend.");
    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
    try {
        await sock.sendMessage(sender, { delete: key });
        return B.send(sock, msg, sender, "🗑️ Message deleted.");
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ Could not delete it, friend. In a group the bot must be an admin, and WhatsApp does not allow deleting very old messages.");
    }
});
