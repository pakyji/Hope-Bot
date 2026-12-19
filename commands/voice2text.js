// .voice2text — transcribe a quoted voice note / audio to English text.
// Usage: reply to a voice note with .voice2text
const B = require("../utils/bigPack");
const { findNode, transcribeAudio, MAX_AUDIO_BYTES } = require("../utils/convertText");

module.exports = B.safe("voice2text", "Voice note to text. Usage: reply to a voice note with .voice2text", async (sock, msg, sender, _args) => {
    const quoted = B.quotedMessage ? B.quotedMessage(msg) : null;
    const found = findNode(quoted && quoted.message, ["audioMessage"]) ||
                  findNode(msg.message, ["audioMessage"]);
    if (!found) {
        return B.send(sock, msg, sender,
            "Usage: reply to a voice note and type .voice2text\n" +
            "Example: quote a voice note + .voice2text");
    }
    const node = found.node || {};
    if (Number(node.fileLength || 0) > MAX_AUDIO_BYTES) {
        return B.send(sock, msg, sender, "This audio is bigger than 8MB, I cannot transcribe it.");
    }
    let buffer = null;
    try { buffer = await B.downloadQuoted(sock, msg); } catch (_e) { buffer = null; }
    if (!buffer || !buffer.length) {
        return B.send(sock, msg, sender, "I could not download that voice note. Send it again and reply with .voice2text.");
    }
    const text = await transcribeAudio(buffer);
    if (!text) {
        return B.send(sock, msg, sender, "Transcription is not available right now. Try again in a bit.");
    }
    if (/^\[could not understand\]$/i.test(text)) {
        return B.send(sock, msg, sender, "I could not understand that voice note.");
    }
    return B.send(sock, msg, sender, `Voice note text:\n\n${text}`);
});
