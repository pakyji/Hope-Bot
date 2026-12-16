// .explain — explain a topic/text simply, from args or a quoted message.
// Usage: .explain <topic or text>  |  reply to a message with .explain
const B = require("../utils/bigPack");

function quotedText(msg) {
    const q = B.quotedMessage(msg);
    const m = (q && q.message) || {};
    return String(
        m.conversation ||
        (m.extendedTextMessage && m.extendedTextMessage.text) ||
        (m.imageMessage && m.imageMessage.caption) ||
        (m.videoMessage && m.videoMessage.caption) ||
        (m.documentMessage && m.documentMessage.caption) ||
        ""
    ).trim();
}

module.exports = B.safe("explain", "Explain something simply. Usage: .explain <topic> or reply with .explain", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = args.join(" ").trim();
    const text = argText && quoted ? `${argText}\n\nContext:\n${quoted}` : (argText || quoted);
    if (!text) return B.send(sock, msg, sender, "Usage: .explain <topic or text>\nOr reply to a message with .explain, friend.");
    const prompt = `Explain the following in simple, everyday words, as if to a smart beginner. Start with a one-line simple meaning, then explain how/why it works, then give one real-life example or analogy. Avoid unnecessary jargon; if a technical term is needed, define it. Reply in English only.\n\n---\n${text.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and patient teacher. Be clear, accurate and concise. Never make up facts; say so if unsure.");
});
