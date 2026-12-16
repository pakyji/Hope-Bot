// .thumbnail — generate a YouTube-style thumbnail image from a topic/title.
// Usage: .thumbnail <video topic or title>  |  Example: .thumbnail GTA 5 heist gone wrong
const B = require("../utils/bigPack");
const tools = require("../tools");

module.exports = B.safe("thumbnail", "Generate a YouTube thumbnail. Usage: .thumbnail <video topic/title>", async (sock, msg, sender, args) => {
    const topic = (args || []).join(" ").trim();
    if (!topic) {
        return B.send(sock, msg, sender,
            "🖼️ *Thumbnail*\nUsage: .thumbnail <video topic or title>\nExample: .thumbnail GTA 5 heist gone wrong, shocked face");
    }
    // Keep the user's topic first (tools caps the prompt at 200 chars),
    // then add thumbnail styling so it reads as a thumbnail, not a photo.
    const prompt = (
        `YouTube thumbnail, 16:9, bold eye-catching design about: ${topic.slice(0, 110)}. ` +
        "One clear main subject, expressive face or dramatic action, bright saturated colours, " +
        "high contrast, clean background, big empty space for title text, no small text, no watermark"
    ).slice(0, 200);
    try {
        if (sock.sendPresenceUpdate) await sock.sendPresenceUpdate("composing", sender).catch(() => {});
        const buf = await tools.generateImageBuffer(prompt);
        if (!buf || !buf.length) throw new Error("empty image buffer");
        return await sock.sendMessage(sender, {
            image: buf,
            caption: `🖼️ Thumbnail: ${topic.slice(0, 200)}`,
        }, { quoted: msg });
    } catch (e) {
        console.error("[thumbnail] error:", e && e.message);
        if (e && /402/.test(e.message)) {
            return B.send(sock, msg, sender, "⏳ Image limit reached, friend, please try again in a minute.");
        }
        return B.send(sock, msg, sender, "❌ Could not create the thumbnail, friend, please change the topic a little and try again.");
    }
});
