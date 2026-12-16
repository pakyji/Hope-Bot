// channel.js — post text or media to the Noor-e-Quran WhatsApp channel (bot must be channel admin).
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
            if (["falaq","falak"].includes(text.toLowerCase())) {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "falaq-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "Chapters for seeking refuge from Satan 🛡️\nSurah Al-Ikhlas (112), Surah Al-Falaq (113), Surah An-Nas (114)\nUrdu translation\nNoor-e-Quran", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The Falaq/Nas video has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (text.toLowerCase() === "kamyabi") {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "kamyabi-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "Prayer for success 🤲\nSurah Al-Baqarah, Verse 201\nNoor-e-Quran", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The prayer-for-success video has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (text.toLowerCase() === "waqiah") {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "waqiah-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "The chapter of blessings in sustenance 🌙\nSurah Al-Waqiah (56)\nUrdu translation\nNoor-e-Quran", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The Surah Al-Waqiah video has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (text.toLowerCase() === "short1") {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "short1-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "The light of the Quran ✨\nUrdu translation: Meraj Uddin Khan\nNoor-e-Quran", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The video has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (text.toLowerCase() === "kahf") {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "kahf-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "Surah Al-Kahf 🕌\nThe blessed chapter for Friday\nRecitation and Urdu translation: Meraj Uddin Khan", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The Surah Al-Kahf video has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (text.toLowerCase() === "rahman") {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "rahman-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "Surah Ar-Rahman 🌿\nSo which of the favors of your Lord would you deny?\nRecitation and Urdu translation: Meraj Uddin Khan", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The Surah Ar-Rahman video has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (text.toLowerCase() === "mulk") {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "mulk-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "Surah Al-Mulk 📖\nRecitation and Urdu translation: Meraj Uddin Khan\nNoor-e-Quran", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The Surah Al-Mulk video has been posted to the channel." }, { quoted: msg });
                return;
            }
            if (text.toLowerCase() === "yaseen") {
                const fs = require("fs");
                const path = require("path");
                const buffer = fs.readFileSync(path.join(__dirname, "..", "assets", "yaseen-channel.mp4"));
                await sock.sendMessage(jid, { video: buffer, caption: "Surah Yaseen 📖\nRecitation and Urdu translation\nNoor-e-Quran", mimetype: "video/mp4" });
                await sock.sendMessage(sender, { text: "✅ The Surah Yaseen video has been posted to the channel." }, { quoted: msg });
                return;
            }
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
