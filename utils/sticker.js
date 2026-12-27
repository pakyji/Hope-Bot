// utils/sticker.js — fully AUTOMATIC image -> sticker conversion.
//
// Any image sent in an allow-listed group is converted to a 512x512 WebP
// sticker and sent back as a quoted reply. No ".sticker" command, no "gay
// sticker" trigger — the messages.upsert handler in index.js calls
// tryAutoSticker() for every incoming message and it only acts on images.
//
// Safety rules (same spirit as the rest of the bot):
//  - Only groups, and only groups on the auto-reply allow-list.
//  - NEVER the bot's own messages (fromMe) — otherwise the bot's own
//    sent images (.image / .genimage results) would sticker-loop forever.
//  - Non-images (video, sticker, audio, text, ...) fall through untouched.
//  - Any failure (download, convert, send) is logged + swallowed: it must
//    never break the handler for this or any other message.
//  - Light anti-spam: at most one auto-sticker per group per
//    STICKER_THROTTLE_MS (bursts of 5 photos at once -> 1 sticker), and
//    images under MIN_IMAGE_BYTES are ignored as junk.
//  - The media download has a hard timeout: a hung download used to fail
//    with zero log lines, which looked exactly like "the bot never saw it".
// sharp (libvips) is heavy native code — do NOT load it at startup.
// It is lazy-required inside imageToSticker() so the bot's baseline
// memory stays low (the 256 MB container died mid-YouTube-download on
// 2026-12-06; every MB of headroom counts). First sticker after a
// restart pays ~1s to load it; afterwards it is cached.
let _sharp = null;
function getSharp() {
    if (!_sharp) _sharp = require("sharp");
    return _sharp;
}

// Baileys 6.x exposes the media downloader as a standalone export —
// sock.downloadMediaMessage does NOT exist (that was the live failure:
// "sock.downloadMediaMessage is not a function"). Same pattern as
// commands/setdp.js, which already downloads images this way.
let downloadMediaMessage = null;
try {
    ({ downloadMediaMessage } = require("@whiskeysockets/baileys"));
} catch (_e) {
    downloadMediaMessage = null;
}

const STICKER_SIZE = 512;          // WhatsApp sticker canvas
const STICKER_QUALITY = 100;        // WebP quality — keeps photos well under 100 KB
const MIN_IMAGE_BYTES = 1024;      // skip trivially small / junk images
const STICKER_THROTTLE_MS = 3000;  // per-group burst throttle (bot's reply cooldown is 2s)
const DOWNLOAD_TIMEOUT_MS = 25000; // a stuck media download fails loudly instead of hanging

// groupJid -> timestamp (ms) of the last auto-sticker sent there.
const lastStickerAt = new Map();

// Unwrap ephemeralMessage / viewOnceMessage / viewOnceMessageV2 /
// documentWithCaptionMessage (incl. nested combos, e.g. view-once inside
// ephemeral) and return the imageMessage — or a documentMessage whose
// mimetype is image/* (WhatsApp "send as document" photos) — or null when
// the message is not an image. Mirrors what Baileys' normalizeMessageContent
// does before downloadMediaMessage, so detection and download agree.
function extractImageMessage(message) {
    let content = message;
    for (let depth = 0; depth < 4 && content && typeof content === "object"; depth++) {
        if (content.imageMessage) return content.imageMessage;
        if (content.documentMessage && typeof content.documentMessage.mimetype === "string"
            && content.documentMessage.mimetype.startsWith("image/")) {
            return content.documentMessage;
        }
        if (content.ephemeralMessage && content.ephemeralMessage.message) {
            content = content.ephemeralMessage.message;
            continue;
        }
        if (content.viewOnceMessage && content.viewOnceMessage.message) {
            content = content.viewOnceMessage.message;
            continue;
        }
        if (content.viewOnceMessageV2 && content.viewOnceMessageV2.message) {
            content = content.viewOnceMessageV2.message;
            continue;
        }
        if (content.documentWithCaptionMessage && content.documentWithCaptionMessage.message) {
            content = content.documentWithCaptionMessage.message;
            continue;
        }
        return null;
    }
    return null;
}

// Top-level media type of a message (after unwrapping), for diagnostics.
// Returns e.g. "imageMessage", "documentMessage", "videoMessage", or null.
function detectMediaType(message) {
    let content = message;
    for (let depth = 0; depth < 4 && content && typeof content === "object"; depth++) {
        for (const key of ["imageMessage", "videoMessage", "documentMessage", "stickerMessage", "audioMessage"]) {
            if (content[key]) return key;
        }
        if (content.ephemeralMessage && content.ephemeralMessage.message) {
            content = content.ephemeralMessage.message;
            continue;
        }
        if (content.viewOnceMessage && content.viewOnceMessage.message) {
            content = content.viewOnceMessage.message;
            continue;
        }
        if (content.viewOnceMessageV2 && content.viewOnceMessageV2.message) {
            content = content.viewOnceMessageV2.message;
            continue;
        }
        if (content.documentWithCaptionMessage && content.documentWithCaptionMessage.message) {
            content = content.documentWithCaptionMessage.message;
            continue;
        }
        return null;
    }
    return null;
}

// Sticker pack identity shown by WhatsApp when someone taps the
// sticker (user order 2026-12-07: "the community — ",
// stylish). WhatsApp reads it from a JSON blob in the WebP EXIF
// chunk; without it the sticker shows no pack name at all.
const STICKER_PACK_ID = "hope-bot-stickers";
const STICKER_PACK_NAME = "⚔️ 𝕿𝖍𝖊 𝕾𝖞𝖓𝖉𝖎𝖈𝖆𝖙𝖊 ⚔️";
const STICKER_PACK_PUBLISHER = "꧁༺ 𝓟𝓻𝓸𝓯𝓮𝓼𝓼𝓸𝓻 ༻꧂";

function _addStickerPackMetadata(webp) {
    try {
        if (!Buffer.isBuffer(webp) || webp.toString("ascii", 0, 4) !== "RIFF" ||
            webp.toString("ascii", 8, 12) !== "WEBP") return webp;
        const json = Buffer.from(JSON.stringify({
            "sticker-pack-id": STICKER_PACK_ID,
            "sticker-pack-name": STICKER_PACK_NAME,
            "sticker-pack-publisher": STICKER_PACK_PUBLISHER,
            "emojis": ["🔥"],
        }), "utf8");
        // Minimal TIFF/EXIF header pointing at the JSON (tag 0x5741),
        // the layout WhatsApp sticker packs use.
        const exifHeader = Buffer.from([
            0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
            0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
        ]);
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32LE(json.length, 0);
        const exif = Buffer.concat([exifHeader, lenBuf, Buffer.from([0x16, 0x00, 0x00, 0x00]), json]);
        const chunkHeader = Buffer.alloc(8);
        chunkHeader.write("EXIF", 0, "ascii");
        chunkHeader.writeUInt32LE(exif.length, 4);
        const parts = [webp, chunkHeader, exif];
        if (exif.length % 2) parts.push(Buffer.from([0]));
        const out = Buffer.concat(parts);
        // Mark EXIF present in the VP8X feature flags (0x08).
        if (out.toString("ascii", 12, 16) === "VP8X") out[20] |= 0x08;
        out.writeUInt32LE(out.length - 8, 4); // RIFF size
        return out;
    } catch (_e) {
        return webp; // metadata must never break the sticker itself
    }
}

// Convert an image buffer (JPEG/PNG/...) to a 512x512 WebP sticker buffer.
// fit "contain" on a transparent background: photos keep their aspect
// ratio (letterboxed with transparency) instead of being cropped.
async function imageToSticker(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < MIN_IMAGE_BYTES) return null;
    // Max clarity within WhatsApp's ~100 KB static-sticker limit:
    // quality 100, no chlondon subsampling, stepping down only if the
    // file would exceed the limit. nearLossless bloated a test photo
    // to 211 KB (vs 58 KB here), so WhatsApp squeezed it back down
    // and it looked unclear (2026-12-09).
    let webp = null;
    for (const quality of [STICKER_QUALITY, 95, 90, 85, 80]) {
        webp = await getSharp()(buffer)
            .resize(STICKER_SIZE, STICKER_SIZE, {
                fit: "contain",
                background: { r: 0, g: 0, b: 0, alpha: 0 },
            })
            .webp({ quality, effort: 6, smartSubsample: false, lossless: false })
            .toBuffer();
        if (webp.length <= 100 * 1024) break;
    }
    // Pack name/author via node-webpmux (proper VP8X extended WebP).
    // The hand-rolled EXIF append made WhatsApp render blank because
    // sharp emits simple VP8/VP8L with no VP8X header (2026-12-07).
    try {
        const { Image } = require("node-webpmux");
        const img = new Image();
        await img.load(webp);
        const json = Buffer.from(JSON.stringify({
            "sticker-pack-id": STICKER_PACK_ID,
            "sticker-pack-name": STICKER_PACK_NAME,
            "sticker-pack-publisher": STICKER_PACK_PUBLISHER,
            "emojis": ["🔥"],
        }), "utf8");
        const exifHeader = Buffer.from([
            0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
            0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
        ]);
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32LE(json.length, 0);
        img.exif = Buffer.concat([exifHeader, lenBuf, Buffer.from([0x16, 0x00, 0x00, 0x00]), json]);
        const out = await img.save(null);
        if (Buffer.isBuffer(out) && out.length > 1000) return out;
    } catch (e) {
        console.log("[auto-sticker] pack metadata failed, plain sticker:", e.message);
    }
    return webp;
}

function isThrottled(groupJid, now = Date.now()) {
    const last = lastStickerAt.get(groupJid) || 0;
    return now - last < STICKER_THROTTLE_MS;
}

function markStickerSent(groupJid, now = Date.now()) {
    lastStickerAt.set(groupJid, now);
}

// The handler entry point. Returns true when a sticker was sent (caller
// should return from the handler), false when nothing was done and the
// message must fall through to the normal handler untouched.
// isAllowedGroup / loadAutoReplyConfig are passed in from index.js — the
// exact pattern the auto-reel branch uses.
function isViewOnceMessage(message) {
    let content = message;
    for (let depth = 0; depth < 4 && content && typeof content === "object"; depth++) {
        if (content.viewOnceMessage || content.viewOnceMessageV2 || content.viewOnceMessageV2Extension) return true;
        if (content.imageMessage?.viewOnce) return true;
        content = content.ephemeralMessage?.message || content.documentWithCaptionMessage?.message || null;
    }
    return false;
}

async function tryAutoSticker(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig) {
    try {
        // Image reply stays ON (owner order 2026-12-27), but a
        // view-once image must never be resent as a sticker.
        if (isViewOnceMessage(msg?.message)) return false;
        if (!isGroup) return false;
        if (msg.key && msg.key.fromMe) return false; // never sticker own images
        if (!msg.message) return false;

        // Diagnostic: prove the image ARRIVED. Text messages never reach
        // here with a media key, so this line only fires for real media.
        const mediaType = detectMediaType(msg.message);
        if (!mediaType) return false;
        console.log(`[auto-sticker] seen ${mediaType} in ${sender}`);

        const imageMsg = extractImageMessage(msg.message);
        if (!imageMsg) {
            console.log(`[auto-sticker] unsupported media type ${mediaType}, skipping`);
            return false;
        }

        if (!(await isAllowedGroup(sock, sender, loadAutoReplyConfig()))) return false;
        if (isThrottled(sender)) return false;

        // Baileys unwraps ephemeral/view-once internally, so the whole
        // msg can be passed as-is (downloadMediaMessage reads
        // msg.message itself). The download has a hard timeout: a
        // hung download must fail loudly instead of hanging forever with
        // zero log lines (which looks like "the bot never saw the image").
        if (!downloadMediaMessage) throw new Error("media downloader unavailable");
        const media = await Promise.race([
            downloadMediaMessage(msg, "buffer", {}),
            new Promise((_, reject) => setTimeout(
                () => reject(new Error("media download timed out")),
                DOWNLOAD_TIMEOUT_MS,
            )),
        ]);
        if (!media || media.length < MIN_IMAGE_BYTES) return false;

        const sticker = await imageToSticker(media);
        if (!sticker) return false;

        await sock.sendMessage(sender, { sticker }, { quoted: msg });
        markStickerSent(sender);
        console.log(`🏷️ Auto-sticker: image -> sticker in ${sender} (${sticker.length} bytes)`);
        return true;
    } catch (e) {
        // A failed sticker conversion must never kill auto-reply for this
        // message or any other — log and fall through silently.
        console.error("[auto-sticker] failed, falling through:", e.message);
        return false;
    }
}

module.exports = {
    imageToSticker,
    extractImageMessage,
    detectMediaType,
    tryAutoSticker,
    isThrottled,
    markStickerSent,
    STICKER_SIZE,
    STICKER_QUALITY,
    MIN_IMAGE_BYTES,
    STICKER_THROTTLE_MS,
    DOWNLOAD_TIMEOUT_MS,
    // Test-only hook: simulate elapsed time between stickers in a group.
    _setLastStickerAt: (groupJid, ts) => lastStickerAt.set(groupJid, ts),
    _resetStickerThrottle: () => lastStickerAt.clear(),
};
