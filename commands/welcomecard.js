// .welcomecard [name] — generate a welcome card image for a member.
// No name given: uses the sender's WhatsApp name. Safe-fail: if image
// generation fails, sends a plain text welcome instead of an error.
const B = require("../utils/bigPack");
const tools = require("../tools");

module.exports = B.safe("welcomecard", "Welcome card image. Usage: .welcomecard [name]", async (sock, msg, sender, args) => {
    const mentioned = B.mentionsOf(msg);
    let name = (args || []).join(" ").replace(/@\d+/g, "").trim();
    if (!name && mentioned.length) name = `@${B.digits(mentioned[0])}`;
    if (!name) name = (msg.pushName || "Friend").trim();
    name = name.slice(0, 40) || "Friend";

    const caption = `🎉 Welcome ${name}! ⚔️\nEnjoy the group 🔥`;
    try {
        await sock.sendPresenceUpdate("composing", sender).catch(() => {});
        const prompt =
            `Premium welcome card poster for a WhatsApp group, bold elegant text "Welcome ${name}" ` +
            "in the center, dark background with golden glowing accents, confetti and light rays, " +
            "festive celebration mood, clean typography, high quality digital art";
        const buf = await tools.generateImageBuffer(prompt);
        if (!buf || !buf.length) throw new Error("empty image buffer");
        return await sock.sendMessage(sender, {
            image: buf,
            caption,
            mentions: mentioned.length ? mentioned : undefined,
        }, { quoted: msg });
    } catch (e) {
        console.error("[welcomecard] image failed:", e && e.message);
        // Safe-fail: text welcome, never a dead-end error.
        try {
            return await sock.sendMessage(sender, {
                text: caption,
                mentions: mentioned.length ? mentioned : undefined,
            }, { quoted: msg });
        } catch (_e2) {
            return B.send(sock, msg, sender, caption);
        }
    }
});
