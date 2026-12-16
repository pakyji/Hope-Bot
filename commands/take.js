// take.js — .take [pack name | author]: reply to a sticker/image to
// re-send it as a sticker under your own pack name.
// NOTE: utils/sticker imageToSticker(buffer) takes NO pack args (pack is
// hardcoded there), so custom pack metadata is applied here via
// node-webpmux EXIF re-tagging. Quoted stickers keep their original WebP
// bytes (animation preserved); quoted images go through imageToSticker.
const B = require("../utils/bigPack");
const { imageToSticker } = require("../utils/sticker");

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

async function retagPack(webp, pack, author) {
    const { Image } = require("node-webpmux");
    const img = new Image();
    await img.load(webp);
    const json = Buffer.from(JSON.stringify({
        "sticker-pack-id": "gay-take-" + Date.now(),
        "sticker-pack-name": pack,
        "sticker-pack-publisher": author,
        "emojis": ["🔥"],
    }), "utf8");
    const header = Buffer.from([
        0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
    ]);
    const len = Buffer.alloc(4);
    len.writeUInt32LE(json.length, 0);
    img.exif = Buffer.concat([header, len, Buffer.from([0x16, 0x00, 0x00, 0x00]), json]);
    const out = await img.save(null);
    return Buffer.isBuffer(out) && out.length > 100 ? out : null;
}

module.exports = B.safe("take",
    "Steal a sticker with your pack name. Reply to a sticker/image: .take My Pack | My Name",
    async (sock, msg, sender, args) => {
        const content = quotedContent(msg);
        if (!content || (!content.stickerMessage && !content.imageMessage)) {
            return B.send(sock, msg, sender,
                "🏷️ Reply to a sticker or image and type:\n.take Pack Name | Author\nExample: .take Syndicate | Professor");
        }
        const raw = args.join(" ").trim();
        const [packPart, authorPart] = raw.split("|").map(s => (s || "").trim());
        const pack = (packPart || "⚔️ 𝕿𝖍𝖊 𝕾𝖞𝖓𝖉𝖎𝖈𝖆𝖙𝖊 ⚔️").slice(0, 64);
        const author = (authorPart || "꧁༺ 𝓟𝓻𝓸𝓯𝓮𝓼𝓼𝓸𝓻 ༻꧂").slice(0, 64);

        const buf = await B.downloadQuoted(sock, msg);
        if (!buf || !buf.length) throw new Error("download empty");

        let sticker = null;
        if (content.stickerMessage) {
            // Keep original WebP (animated stickers stay animated).
            sticker = buf;
        } else {
            sticker = await imageToSticker(buf);
            if (!sticker) throw new Error("imageToSticker failed (image too small?)");
        }
        let tagged = null;
        try { tagged = await retagPack(sticker, pack, author); } catch (e) {
            console.error("[take] pack retag failed:", e.message);
        }
        await sock.sendMessage(sender, { sticker: tagged || sticker }, { quoted: msg });
        if (!tagged) {
            await B.send(sock, msg, sender,
                "⚠️ Sticker sent, but the pack name could not be set, friend.");
        }
    });
