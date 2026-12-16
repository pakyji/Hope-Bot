// toimg.js — .toimg: reply to a sticker to get it back as a PNG image.
// Animated stickers: only the first frame becomes the image (honest limit).
const B = require("../utils/bigPack");

function quotedContent(msg) {
    const q = B.quotedMessage(msg);
    if (!q) return null;
    let m = q.message;
    for (let d = 0; d < 4 && m && typeof m === "object"; d++) {
        if (m.stickerMessage || m.imageMessage) return m;
        const inner = (m.ephemeralMessage && m.ephemeralMessage.message) ||
            (m.viewOnceMessage && m.viewOnceMessage.message) ||
            (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) ||
            (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message);
        if (!inner) return m;
        m = inner;
    }
    return m;
}

module.exports = B.safe("toimg",
    "Sticker to image. Reply to a sticker: .toimg",
    async (sock, msg, sender) => {
        const content = quotedContent(msg);
        if (!content || (!content.stickerMessage && !content.imageMessage)) {
            return B.send(sock, msg, sender,
                "🖼️ Reply to a sticker and type .toimg, friend.");
        }
        const buf = await B.downloadQuoted(sock, msg);
        if (!buf || !buf.length) throw new Error("download empty");
        let png;
        try {
            const sharp = require("sharp");
            png = await sharp(buf).png().toBuffer();
        } catch (e) {
            console.error("[toimg] sharp failed:", e.message);
            return B.send(sock, msg, sender,
                "❌ That sticker couldn't be converted to an image, friend.");
        }
        const animated = !!(content.stickerMessage && content.stickerMessage.isAnimated);
        await sock.sendMessage(sender, {
            image: png,
            caption: animated
                ? "🖼️ That was an animated sticker — this is its first frame. Use .tovideo for the full animation."
                : "🖼️ Sticker → Image",
        }, { quoted: msg });
    });
