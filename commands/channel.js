// channel.js — post text or media to your WhatsApp channel (bot must be channel admin).
// Usage: .channel <text>  |  reply to a video/image with .channel [caption]
const CHANNEL_INVITE = process.env.CHANNEL_INVITE || "";
let cachedJid = null;
let downloadMediaMessage = null;
try {
    ({ downloadMediaMessage } = require("@whiskeysockets/baileys"));
} catch (e) {
    downloadMediaMessage = null;
}

function unwrapMessage(message) {
    let current = message || {};
    for (let i = 0; i < 5; i++) {
        if (current.ephemeralMessage?.message) current = current.ephemeralMessage.message;
        else if (current.viewOnceMessage?.message) current = current.viewOnceMessage.message;
        else if (current.viewOnceMessageV2?.message) current = current.viewOnceMessageV2.message;
        else if (current.viewOnceMessageV2Extension?.message) current = current.viewOnceMessageV2Extension.message;
        else if (current.documentWithCaptionMessage?.message) current = current.documentWithCaptionMessage.message;
        else break;
    }
    return current;
}

async function resolveChannelJid(sock) {
    if (cachedJid) return cachedJid;
    if (!CHANNEL_INVITE) throw new Error("CHANNEL_INVITE env is not set");
    const meta = await sock.newsletterMetadata("invite", CHANNEL_INVITE);
    if (!meta || !meta.id) throw new Error("channel not found");
    cachedJid = meta.id.endsWith("@newsletter") ? meta.id : meta.id + "@newsletter";
    return cachedJid;
}

module.exports = {
    name: "channel",
    description: "Post to the WhatsApp channel: .channel <text>, or reply to video/image with .channel",
    async execute(sock, msg, sender, args) {
        const B = require("../utils/bigPack");
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const text = (args || []).join(" ").trim();
        const current = unwrapMessage(msg.message);
        const currentType = Object.keys(current)[0];
        const contextInfo = current.extendedTextMessage?.contextInfo
            || current[currentType]?.contextInfo;
        const quoted = unwrapMessage(contextInfo?.quotedMessage);
        // Support both replying to media and sending media with the
        // caption ".channel" on the media itself.
        const mediaMessage = quoted.videoMessage || quoted.imageMessage ? quoted : current;
        const videoMsg = mediaMessage?.videoMessage;
        const imageMsg = mediaMessage?.imageMessage;
        try {
            const jid = await resolveChannelJid(sock);
            if ((videoMsg || imageMsg) && downloadMediaMessage) {
                const buffer = await downloadMediaMessage({ message: mediaMessage }, "buffer", {});
                if (videoMsg) {
                    await sock.sendMessage(jid, { video: buffer, caption: text || undefined, mimetype: "video/mp4" });
                } else {
                    await sock.sendMessage(jid, { image: buffer, caption: text || undefined });
                }
                await sock.sendMessage(sender, { text: "✅ The media has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (!text) {
                await sock.sendMessage(sender, { text: "Usage: .channel <text>\nOr reply to a video/image with .channel." }, { quoted: msg });
                return;
            }
            await sock.sendMessage(jid, { text });
            await sock.sendMessage(sender, { text: "✅ Posted to the channel." }, { quoted: msg });
        } catch (e) {
            cachedJid = null;
            await sock.sendMessage(sender, { text: "❌ Could not post to the channel: " + (e.message || e) }, { quoted: msg });
        }
    },
};
