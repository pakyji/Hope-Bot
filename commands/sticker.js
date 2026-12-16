// sticker.js — .sticker <prompt>: AI image sent as a WhatsApp sticker.
const { generateImageBuffer } = require("../tools");
const { imageToSticker } = require("../utils/sticker");

module.exports = {
    name: "sticker",
    description: "Generate a sticker. Usage: .sticker <what to create>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return sock.sendMessage(sender, {
                text: "Usage: .sticker <what to create>\nExample: .sticker cute cat with sunglasses",
            }, { quoted: msg });
        }
        const prompt = args.join(" ").slice(0, 200);
        try {
            await sock.sendPresenceUpdate("composing", sender).catch(() => {});
            const img = await generateImageBuffer(prompt + ", sticker style, bold outline, plain background");
            const sticker = await imageToSticker(img);
            if (!sticker) throw new Error("sticker convert failed");
            await sock.sendMessage(sender, { sticker }, { quoted: msg });
        } catch (e) {
            console.error("[sticker-gen] failed:", e.message);
            await sock.sendMessage(sender, {
                text: /402/.test(e.message)
                    ? "⏳ Image limit — please try again in a minute."
                    : "❌ Couldn't create the sticker, please try again, friend.",
            }, { quoted: msg });
        }
    },
};
