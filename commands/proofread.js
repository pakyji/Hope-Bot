// .proofread — fix grammar/spelling/punctuation, from args or a quoted message.
// Usage: .proofread <text>  |  reply to a message with .proofread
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

module.exports = B.safe("proofread", "Proofread text. Usage: .proofread <text> or reply with .proofread", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = args.join(" ").trim();
    const text = quoted || argText;
    if (!text) return B.send(sock, msg, sender, "Usage: .proofread <text>\nOr reply to a message and type .proofread, friend.");
    const note = quoted && argText ? `\nUser note: ${argText}` : "";
    const prompt = `Proofread the text below: fix spelling, grammar and punctuation only. Do NOT change the meaning, tone or style. Output in English only; if the original is not in English, give the corrected English version. Keep names and numbers exact. Output format:\n✅ Corrected:\n<the corrected text>\n\nThen, only if you changed something, a short "Changes:" list of the main fixes. If the text is already correct, say it looks fine and repeat it unchanged.${note}\n\n---\n${text.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and meticulous proofreader. Reply in English only. Minimal, accurate corrections only; never rewrite the author's voice.");
});
