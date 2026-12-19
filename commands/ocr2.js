// .ocr2 — OCR a quoted image keeping the ORIGINAL language/script
// (.img2text gives English instead). Optional language hint.
// Usage: reply to an image with .ocr2 [language]
// Example: quote an Urdu poster + .ocr2 urdu
const B = require("../utils/bigPack");
const { findNode, ocrImage, MAX_IMAGE_BYTES } = require("../utils/convertText");

module.exports = B.safe("ocr2", "OCR image, original script. Usage: reply to an image with .ocr2 [language]", async (sock, msg, sender, args) => {
    const quoted = B.quotedMessage ? B.quotedMessage(msg) : null;
    const found = findNode(quoted && quoted.message, ["imageMessage", "documentMessage"]) ||
                  findNode(msg.message, ["imageMessage", "documentMessage"]);
    const node = found && found.node;
    const mime = String((node && node.mimetype) || "").toLowerCase();
    if (!node || !mime.startsWith("image/")) {
        return B.send(sock, msg, sender,
            "Usage: reply to an image and type .ocr2\n" +
            "Example: quote a poster + .ocr2 urdu\n" +
            "The text comes back in its original language. For English, use .img2text.");
    }
    if (Number(node.fileLength || 0) > MAX_IMAGE_BYTES) {
        return B.send(sock, msg, sender, "This image is bigger than 6MB, I cannot read it.");
    }
    let buffer = null;
    try { buffer = await B.downloadQuoted(sock, msg); } catch (_e) { buffer = null; }
    if (!buffer || !buffer.length) {
        return B.send(sock, msg, sender, "I could not download that image. Send it again and reply with .ocr2.");
    }
    const langHint = (args || []).join(" ").trim().slice(0, 40);
    const text = await ocrImage(buffer, node.mimetype, { keepOriginal: true, langHint });
    if (!text) {
        return B.send(sock, msg, sender, "OCR is not available right now. Try again in a bit.");
    }
    if (/^\[no text\]$/i.test(text)) {
        return B.send(sock, msg, sender, "No readable text found in that image.");
    }
    return B.send(sock, msg, sender, `OCR text:\n\n${text}`);
});
