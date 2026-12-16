// .fixbug — return fixed code for buggy code / an error, from args or a quoted message.
// Usage: .fixbug <code or error>  |  reply to code/error with .fixbug [what the problem is]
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

module.exports = B.safe("fixbug", "Fix buggy code. Usage: .fixbug <code/error> or reply to it with .fixbug", async (sock, msg, sender, args) => {
    const quoted = quotedText(msg);
    const argText = (args || []).join(" ").trim();
    const subject = quoted || argText;
    if (!subject) {
        return B.send(sock, msg, sender,
            "🔧 *Fixbug*\nUsage: .fixbug <buggy code or error message>\nOr reply to a code/error message with .fixbug.");
    }
    const note = quoted && argText ? `\nThe user says the problem is: ${argText}` : "";
    const prompt =
        "Fix the bug in this code and/or resolve this error. Output, in order: 1) *Bug* — one line on what was wrong, " +
        "2) *Fixed code* — the complete corrected code in a single code block (keep the original language, style and structure; " +
        "change only what the fix needs, do not rewrite unrelated parts), 3) *What changed* — short bullet list of the changes and why, " +
        "4) *Check* — how to verify it works now. " +
        "If only an error message is given with no code, explain the cause and show the corrected pattern/snippet for that error. " +
        "If key context is missing, state your assumption in one line instead of inventing unseen code. " +
        "Use only real, standard libraries/APIs — never invent functions or packages. " +
        "Reply in English only; code stays in English." +
        `${note}\n\n---\n${subject.slice(0, 3500)}`;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, a friendly WhatsApp assistant and senior developer. Fix minimally and correctly; be honest about assumptions.");
});
