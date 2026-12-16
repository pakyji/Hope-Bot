// .hidetag — Mention every group member without showing @tags in the text.
// Usage: .hidetag [message]  (or reply to a text message with .hidetag)
// Admins only, to prevent mention spam.
const B = require("../utils/bigPack");
const P = require("../utils/protect-broadcast");

function quotedText(msg) {
    const q = B.quotedMessage(msg);
    const m = (q && q.message) || {};
    return (
        m.conversation ||
        (m.extendedTextMessage && m.extendedTextMessage.text) ||
        (m.imageMessage && m.imageMessage.caption) ||
        (m.videoMessage && m.videoMessage.caption) ||
        (m.documentMessage && m.documentMessage.caption) ||
        ""
    ).trim();
}

module.exports = B.safe(
    "hidetag",
    "Hidden-tag all group members. Usage: .hidetag [message] (admins only)",
    async (sock, msg, sender, args) => {
        if (!(await B.requireAdmin(sock, msg, sender))) return;

        const meta = await B.groupMeta(sock, sender);
        const participants = ((meta && meta.participants) || []).map((p) => p.id).filter(Boolean);
        if (!participants.length) {
            return B.send(sock, msg, sender, "❌ Could not find the group members. Please try again.");
        }

        const gate = P.tryAcquireTagall(sender);
        if (!gate.allowed) return B.send(sock, msg, sender, P.denialMessage(gate));
        const text = args.join(" ").trim() || quotedText(msg) || "📣 Attention, everyone!";
        const plan = P.chunkMentions(participants);
        for (let i = 0; i < plan.chunks.length; i++) {
            await sock.sendMessage(sender, { text: text.slice(0, 3500), mentions: plan.chunks[i] }, { quoted: msg });
            if (i < plan.chunks.length - 1) await P.sleep(P.nextChunkDelayMs());
        }
    }
);
