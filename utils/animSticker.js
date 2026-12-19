// Animated sticker from video/GIF (user order 2026-12-07).
// Any video in an allow-listed group -> animated WebP sticker
// (512x512, max 6s, 12fps) via bundled ffmpeg. WhatsApp animated
// stickers must stay under ~1 MB, so quality steps down until it fits.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");

const FFMPEG = path.join(__dirname, "..", "ffmpeg");
const MAX_VIDEO_BYTES = 32 * 1024 * 1024;
const MAX_STICKER_BYTES = 950 * 1024;
const THROTTLE_MS = 5000;
const lastAt = new Map();

function extractVideoMessage(message) {
    let content = message;
    for (let depth = 0; depth < 4 && content && typeof content === "object"; depth++) {
        if (content.videoMessage) return content.videoMessage;
        if (content.ephemeralMessage?.message) { content = content.ephemeralMessage.message; continue; }
        if (content.viewOnceMessage?.message) { content = content.viewOnceMessage.message; continue; }
        if (content.viewOnceMessageV2?.message) { content = content.viewOnceMessageV2.message; continue; }
        return null;
    }
    return null;
}

function runFfmpeg(args, timeoutMs) {
    return new Promise((resolve, reject) => {
        execFile(FFMPEG, args, { timeout: timeoutMs || 120000 }, (err, _stdout, stderr) => {
            if (err) return reject(new Error(String(stderr || err.message).slice(-300)));
            resolve();
        });
    });
}

async function videoToAnimatedSticker(buffer) {
    const stamp = Date.now();
    const inPath = path.join(os.tmpdir(), `gay-anim-${stamp}.mp4`);
    fs.writeFileSync(inPath, buffer);
    try {
        for (const quality of [100, 95, 90, 80, 65, 50, 35]) {
            const outPath = path.join(os.tmpdir(), `gay-anim-${stamp}-${quality}.webp`);
            await runFfmpeg([
                "-y", "-i", inPath, "-t", "6",
                "-vf", "fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0",
                "-c:v", "libwebp", "-loop", "0", "-q:v", String(quality),
                "-preset", "default", "-an", outPath,
            ]);
            const size = fs.statSync(outPath).size;
            if (size <= MAX_STICKER_BYTES) {
                const out = fs.readFileSync(outPath);
                try { fs.unlinkSync(outPath); } catch (_e) {}
                return out;
            }
            try { fs.unlinkSync(outPath); } catch (_e) {}
        }
        return null; // too big even at lowest quality
    } finally {
        try { fs.unlinkSync(inPath); } catch (_e) {}
    }
}

async function tryAnimatedSticker(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig) {
    try {
        if (!isGroup || !msg.message || (msg.key && msg.key.fromMe)) return false;
        const video = extractVideoMessage(msg.message);
        if (!video) return false;
        if (!(await isAllowedGroup(sock, sender, loadAutoReplyConfig()))) return false;
        const now = Date.now();
        if (now - (lastAt.get(sender) || 0) < THROTTLE_MS) return true;
        lastAt.set(sender, now);
        if (Number(video.fileLength || 0) > MAX_VIDEO_BYTES) return true;
        try { fs.chmodSync(FFMPEG, 0o755); } catch (_e) {}
        const buffer = await Promise.race([
            downloadMediaMessage(msg, "buffer", {}),
            new Promise((_, rej) => setTimeout(() => rej(new Error("download timed out")), 60000)),
        ]);
        const sticker = await videoToAnimatedSticker(buffer);
        if (!sticker) {
            console.log("[anim-sticker] too big after quality steps");
            return true;
        }
        await sock.sendMessage(sender, { sticker }, { quoted: msg });
        console.log(`[anim-sticker] sent in ${sender} (${sticker.length} bytes)`);
        return true;
    } catch (e) {
        console.log("[anim-sticker] failed:", e.message);
        return true;
    }
}

module.exports = { tryAnimatedSticker, extractVideoMessage, videoToAnimatedSticker };
