// pin.js — pin the quoted message (admin in groups). .pin [24h|7d|30d]
const B = require("../utils/bigPack");

const DURATIONS = { "24h": 86400, "1d": 86400, "7d": 604800, "30d": 2592000 };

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

module.exports = B.safe("pin", "Pin the quoted message (admin) — reply with .pin [24h|7d|30d]", async (sock, msg, sender, args) => {
    const key = quotedKey(sock, msg, sender);
    if (!key) return B.send(sock, msg, sender, "📌 Reply to the message you want to pin and type *.pin*, friend. Duration: *.pin 24h* / *.pin 7d* / *.pin 30d*");
    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
    const label = String((args && args[0]) || "7d").toLowerCase();
    const time = DURATIONS[label];
    if (!time) return B.send(sock, msg, sender, "📌 Only these durations work, friend: *.pin 24h*, *.pin 7d* or *.pin 30d* (default 7d).");
    try {
        // Baileys: type 1 = PIN_FOR_ALL
        await sock.sendMessage(sender, { pin: key, type: 1, time });
        return B.send(sock, msg, sender, `📌 Message pinned (for ${label}).`);
    } catch (e) {
        return B.send(sock, msg, sender, "❌ Could not pin, friend. Maybe 3 messages are already pinned (WhatsApp's limit), or the bot does not have permission to pin in the group.");
    }
});
