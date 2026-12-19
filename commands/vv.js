// vv.js — Levanter-style .vv: reply to a view-once message with .vv,
// bot forwards it back without the view-once flag.
let downloadMediaMessage = null;
try { ({ downloadMediaMessage } = require("@whiskeysockets/baileys")); } catch (_e) {}

function unwrap(message) {
    let c = message || {};
    for (let i = 0; i < 5; i++) {
        if (c.ephemeralMessage?.message) c = c.ephemeralMessage.message;
        else if (c.viewOnceMessage?.message) c = c.viewOnceMessage.message;
        else if (c.viewOnceMessageV2?.message) c = c.viewOnceMessageV2.message;
        else if (c.viewOnceMessageV2Extension?.message) c = c.viewOnceMessageV2Extension.message;
        else if (c.documentWithCaptionMessage?.message) c = c.documentWithCaptionMessage.message;
        else break;
    }
    return c;
}

module.exports = {
    name: "vv",
    description: "Open view-once: reply to a view-once message with .vv",
    async execute(sock, msg, sender, _args) {
        const current = unwrap(msg.message);
        const type = Object.keys(current)[0];
        const ctx = current.extendedTextMessage?.contextInfo || current[type]?.contextInfo;
        const quotedRaw = ctx?.quotedMessage;
        const quoted = unwrap(quotedRaw);
        const mediaType = ["imageMessage", "videoMessage", "audioMessage"].find(t => quoted[t]);
        console.log(`[vv] quoted keys=${quotedRaw ? Object.keys(quotedRaw).join(",") : "none"} media=${mediaType || "none"} viewOnce=${mediaType ? quoted[mediaType].viewOnce : "-"}`);
        if (!mediaType) {
            await sock.sendMessage(sender, { text: "Reply to a view-once photo/video with .vv and I will open it." }, { quoted: msg });
            return;
        }
        try {
            const fakeMsg = { key: { remoteJid: sender, id: ctx.stanzaId, participant: ctx.participant }, message: quoted };
            const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
            const kind = mediaType.replace("Message", "");
            await sock.sendMessage(sender, { [kind]: buf, caption: "👁️ View once opened" }, { quoted: msg });
            console.log(`[vv] resent ${mediaType} ${buf.length} bytes`);
        } catch (e) {
            console.error("[vv] failed:", e.message);
            await sock.sendMessage(sender, { text: "This view-once could not be opened — WhatsApp did not give the media to the bot." }, { quoted: msg });
        }
    }
};
