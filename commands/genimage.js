// .genimage — generate an AI image from a text prompt (Pollination, free, no key).
// Example: .genimage silver eagle over a city at night  |  .genimage cute cat astronaut
const { generateImageBuffer } = require("../tools");
const imageCommand = require("./image");

module.exports = {
    name: "genimage",
    description: "Generate an AI image from a prompt. Usage: .genimage <what to create>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return await sock.sendMessage(sender, {
                text: "Usage: .genimage <what to create>\nExample: .genimage silver eagle over a city at night"
            }, { quoted: msg });
        }
        try {
            await sock.sendPresenceUpdate("composing", sender);
            const prompt = args.join(" ").slice(0, 200);
            const buf = await generateImageBuffer(prompt);
            return await sock.sendMessage(sender, {
                image: buf,
                caption: `🎨 ${prompt}`
            }, { quoted: msg });
        } catch (error) {
            console.error("Genimage command error:", error);
            if (/402/.test(error.message)) {
                return await sock.sendMessage(sender, {
                    text: "⏳ Image limit — try again in a minute."
                }, { quoted: msg });
            }
            // Fallback: a stock photo for the same prompt, with a plain
            // note — better than a dead-end error and no image at all.
            try {
                await sock.sendMessage(sender, {
                    text: "The image could not be generated, so here is a photo instead."
                }, { quoted: msg });
                await imageCommand.execute(sock, msg, sender, args);
            } catch (_e2) {
                await sock.sendMessage(sender, { text: "❌ The image could not be created. Please try again." }, { quoted: msg });
            }
        }
    }
};
