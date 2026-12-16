// .rewrite — rewrite text better, from args or a quoted message.
// Usage: .rewrite <text>  |  reply with .rewrite [style, e.g. formal / short / funny]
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

module.exports = B.safe("rewrite", "Rewrite text better. Usage: .rewrite <text> or reply with .rewrite [style]", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = args.join(" ").trim();
    const text = quoted || argText;
    if (!text) return B.send(sock, msg, sender, "Usage: .rewrite <text>\nOr reply to a message with .rewrite; you can also give a style: .rewrite formal");
    const style = quoted && argText ? `Requested style/tone: ${argText}. ` : "";
    const prompt = `Rewrite the text below so it reads clearly and naturally. ${style}Keep the exact meaning, facts, names and numbers; write it in English only. Fix awkward phrasing and grammar while rewriting. Output ONLY the rewritten text — no introduction, no explanation, no quotes around it.\n\n---\n${text.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and sharp editor. Preserve meaning exactly; improve only wording and flow.");
});
