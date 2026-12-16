// .debug — find and explain the bug in code / an error, from args or a quoted message.
// Usage: .debug <code or error>  |  reply to code/error with .debug [question]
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

module.exports = B.safe("debug", "Debug code or an error. Usage: .debug <code/error> or reply to it with .debug", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = (args || []).join(" ").trim();
    const subject = quoted || argText;
    if (!subject) {
        return B.send(sock, msg, sender,
            "🐛 *Debug*\nUsage: .debug <code or error message>\nOr reply to a code/error message with .debug, friend.");
    }
    const question = quoted && argText ? `\nThe user specifically asks / says: ${argText}` : "";
    const prompt =
        "Debug this code and/or error message. Cover, in order: 1) *Problem* — what is actually going wrong, in one or two lines, " +
        "2) *Cause* — the exact line/part responsible and why it fails, 3) *Fix* — the corrected snippet (only the changed part, " +
        "not the whole file unless it is short), 4) *Check* — how to verify the fix works. " +
        "Base everything only on what is shown; if key context is missing (e.g. a variable or import is not shown), say what is missing " +
        "and give the most likely cause instead of inventing code. Never invent functions, packages or error meanings. " +
        "Reply in English only; code stays in English." +
        `${question}\n\n---\n${subject.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and careful debugger. Diagnose only what the code/error shows; never invent behaviour.");
});
