// .generatecode — generate code from a description in args or a quoted message.
// Usage: .generatecode <what to build, language>  |  reply to a spec with .generatecode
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

module.exports = B.safe("generatecode", "Generate code. Usage: .generatecode <description> or reply to a spec with .generatecode", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = args.join(" ").trim();
    const spec = argText && quoted ? `${argText}\n\nDetails:\n${quoted}` : (argText || quoted);
    if (!spec) return B.send(sock, msg, sender, "Usage: .generatecode <what to build, in which language>\nExample: .generatecode build a password generator in Python");
    const prompt = `Write working code for this request. Use the language/framework named in the request; if none is named, pick the most sensible one and state it. Output: one short line saying what you built, then the complete code in a single code block, then a brief "how to run/use" note. Keep it clean and commented where it helps. Use only real, standard libraries/APIs — never invent functions, packages or endpoints. If the request is ambiguous, make the most reasonable assumption and note it in one line instead of asking questions. Reply in English only.\n\nRequest:\n${spec.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and senior developer. Write correct, runnable code; be honest about assumptions and limits.");
});
