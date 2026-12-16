// .summarize — summarize text from args or a quoted message.
// Usage: .summarize <text>  |  reply to a message with .summarize [focus]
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

module.exports = B.safe("summarize", "Summarize text. Usage: .summarize <text> or reply with .summarize", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = args.join(" ").trim();
    const text = quoted || argText;
    if (!text) return B.send(sock, msg, sender, "Usage: .summarize <text>\nOr reply to a message and type .summarize, friend.");
    const focus = quoted && argText ? `\nFocus especially on: ${argText}` : "";
    const prompt = `Summarize the following text faithfully. Give the main idea in 1-2 lines, then the key points as short bullets. Do not add facts that are not in the text, and keep names, numbers and dates exact. Reply in English only, even if the text is in another language.${focus}\n\n---\n${text.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant who summarizes accurately and concisely. Never invent details.");
});
