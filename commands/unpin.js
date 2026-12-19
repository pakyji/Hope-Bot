// unpin.js — unpin the quoted message (admin in groups).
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

module.exports = B.safe("unpin", "Unpin the quoted pinned message (admin) — reply with .unpin", async (sock, msg, sender) => {
    const key = quotedKey(sock, msg, sender);
    if (!key) return B.send(sock, msg, sender, "📌 Reply to the pinned message you want to unpin and type *.unpin*, friend.");
    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
    try {
        // Baileys: type 2 = UNPIN_FOR_ALL
        await sock.sendMessage(sender, { pin: key, type: 2 });
        return B.send(sock, msg, sender, "📌 Message unpinned.");
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ Unpin failed, friend. That message may not be pinned, or the bot may not have permission in this group.");
    }
});
