// sticker.js — .sticker: better sticker maker.
//  Reply to a photo  -> static sticker
//  Reply to a video/GIF -> animated sticker (max 6s)
//  .sticker <prompt> -> AI image sent as a sticker
const B = require("../utils/bigPack");
const { generateImageBuffer } = require("../tools");
const { imageToSticker, extractImageMessage } = require("../utils/sticker");
const { extractVideoMessage, videoToAnimatedSticker } = require("../utils/animSticker");

module.exports = {
    name: "sticker",
    description: "Make a sticker: reply to a photo/video with .sticker, or .sticker <what to create>",
    async execute(sock, msg, sender, args) {
        const quoted = B.quotedMessage(msg);
        const message = quoted && quoted.message;
        try {
            if (quoted && message && extractImageMessage(message)) {
                const buf = await B.downloadQuoted(sock, msg);
                const sticker = await imageToSticker(buf);
                if (!sticker) throw new Error("sticker convert failed");
                return await sock.sendMessage(sender, { sticker }, { quoted: msg });
            }
            if (quoted && message && extractVideoMessage(message)) {
                const buf = await B.downloadQuoted(sock, msg);
                if (!buf || buf.length > 32 * 1024 * 1024) {
                    return sock.sendMessage(sender, { text: "❌ That video is too big for a sticker (max 32 MB)." }, { quoted: msg });
                }
                const sticker = await videoToAnimatedSticker(buf);
                if (!sticker) {
                    return sock.sendMessage(sender, { text: "❌ That video could not fit as a sticker. Try a shorter clip." }, { quoted: msg });
                }
                return await sock.sendMessage(sender, { sticker }, { quoted: msg });
            }
            if (!args.length) {
                return sock.sendMessage(sender, {
                    text: "🏷️ *Sticker*\nReply to a photo/video with .sticker\nOr: .sticker <what to create>\nExample: .sticker cute cat with sunglasses",
                }, { quoted: msg });
            }
            const prompt = args.join(" ").slice(0, 200);
            await sock.sendPresenceUpdate("composing", sender).catch(() => {});
            const img = await generateImageBuffer(`${prompt}, sticker style, bold outline, plain background`);
            const sticker = await imageToSticker(img);
            if (!sticker) throw new Error("sticker convert failed");
            await sock.sendMessage(sender, { sticker }, { quoted: msg });
        } catch (e) {
            console.error("[sticker] failed:", e.message);
            await sock.sendMessage(sender, {
                text: /402/.test(e.message)
                    ? "⏳ Image limit — please try again in a minute."
                    : "❌ Couldn't create the sticker, please try again.",
            }, { quoted: msg }).catch(() => {});
        }
    },
};
