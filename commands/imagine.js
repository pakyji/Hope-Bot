// .imagine — generate an AI image from a text prompt.
// Usage: .imagine <what to imagine>  |  Example: .imagine silver eagle over a city at night
const B = require("../utils/bigPack");
const tools = require("../tools");

module.exports = B.safe("imagine", "Generate an AI image. Usage: .imagine <what to imagine>", async (sock, msg, sender, args) => {
    const prompt = (args || []).join(" ").trim();
    if (!prompt) {
        return B.send(sock, msg, sender,
            "🎨 *Imagine*\nUsage: .imagine <what to create>\nExample: .imagine silver eagle over a city at night, cinematic light");
    }
    try {
        if (sock.sendPresenceUpdate) await sock.sendPresenceUpdate("composing", sender).catch(() => {});
        const buf = await tools.generateImageBuffer(prompt.slice(0, 200));
        if (!buf || !buf.length) throw new Error("empty image buffer");
        return await sock.sendMessage(sender, {
            image: buf,
            caption: `🎨 ${prompt.slice(0, 200)}`,
        }, { quoted: msg });
    } catch (e) {
        console.error("[imagine] error:", e && e.message);
        if (e && /402/.test(e.message)) {
            return B.send(sock, msg, sender, "⏳ Image limit reached. Please try again in a minute.");
        }
        return B.send(sock, msg, sender, "❌ Could not create the image. Change the prompt a little and try again.");
    }
});
