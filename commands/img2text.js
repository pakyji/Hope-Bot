// .img2text — read the text in a quoted image, output in English.
// Usage: reply to an image with .img2text
const B = require("../utils/bigPack");
const { findNode, ocrImage, MAX_IMAGE_BYTES } = require("../utils/convertText");

module.exports = B.safe("img2text", "Image to text (English). Usage: reply to an image with .img2text", async (sock, msg, sender, _args) => {
    const quoted = B.quotedMessage ? B.quotedMessage(msg) : null;
    const found = findNode(quoted && quoted.message, ["imageMessage"]) ||
                  findNode(msg.message, ["imageMessage"]);
    if (!found) {
        return B.send(sock, msg, sender,
            "Usage: reply to an image and type .img2text\n" +
            "Example: quote a photo with text + .img2text");
    }
    const node = found.node || {};
    if (Number(node.fileLength || 0) > MAX_IMAGE_BYTES) {
        return B.send(sock, msg, sender, "This image is bigger than 6MB, I cannot read it.");
    }
    let buffer = null;
    try { buffer = await B.downloadQuoted(sock, msg); } catch (_e) { buffer = null; }
    if (!buffer || !buffer.length) {
        return B.send(sock, msg, sender, "I could not download that image. Send it again and reply with .img2text.");
    }
    const text = await ocrImage(buffer, node.mimetype, { keepOriginal: false });
    if (!text) {
        return B.send(sock, msg, sender, "Image text reading is not available right now. Try again in a bit.");
    }
    if (/^\[no text\]$/i.test(text)) {
        return B.send(sock, msg, sender, "No readable text found in that image.");
    }
    return B.send(sock, msg, sender, `Image text:\n\n${text}`);
});
