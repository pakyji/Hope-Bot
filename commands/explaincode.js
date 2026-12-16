// .explaincode — explain code from args or a quoted message.
// Usage: .explaincode <code>  |  reply to code with .explaincode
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

module.exports = B.safe("explaincode", "Explain code. Usage: .explaincode <code> or reply to code with .explaincode", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = args.join(" ").trim();
    const code = quoted || argText;
    if (!code) return B.send(sock, msg, sender, "Usage: .explaincode <code>\nOr reply to a message containing code with .explaincode.");
    const question = quoted && argText ? `\nThe user specifically asks: ${argText}` : "";
    const prompt = `Explain this code for a learner. Cover, in order: 1) what it does overall (one line), 2) step-by-step walkthrough of the important parts, 3) inputs and outputs/return value, 4) any bugs, risks or edge cases you can actually see in the code. Do not rewrite the whole code unless a tiny snippet helps. If it is not code, say so politely. Reply in English only.${question}\n\n---\n${code.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and careful code reviewer. Explain only what the code shows; never invent functions or behaviour.");
});
