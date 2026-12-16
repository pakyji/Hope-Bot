// .coder — write working code from a description in args or a quoted message.
// Usage: .coder <what to build, in which language>  |  reply to a spec with .coder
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

module.exports = B.safe("coder", "Write code for you. Usage: .coder <what to build> or reply to a spec with .coder", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = (args || []).join(" ").trim();
    const spec = argText && quoted ? `${argText}\n\nDetails:\n${quoted}` : (argText || quoted);
    if (!spec) {
        return B.send(sock, msg, sender,
            "💻 *Coder*\nUsage: .coder <what to build, in which language>\nExample: .coder build a password generator in Python\nOr reply to a spec message with .coder.");
    }
    const prompt =
        "Write complete, working code for this request. Use the language/framework named in the request; " +
        "if none is named, pick the most sensible one and state it. Output: one short line saying what you built, " +
        "then the complete code in a single code block, then a brief \"how to run/use\" note and one small usage example if it helps. " +
        "Keep it clean, handle obvious errors/edge cases, and comment only where it helps. " +
        "Use only real, standard libraries/APIs — never invent functions, packages or endpoints. " +
        "If the request is ambiguous, make the most reasonable assumption and note it in one line instead of asking questions. " +
        "Reply in English only; code and identifiers stay in English." +
        `\n\nRequest:\n${spec.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and senior developer. Write correct, runnable code; be honest about assumptions and limits.");
});
