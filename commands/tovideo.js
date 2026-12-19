// tovideo.js — .tovideo: reply to a GIF / animated sticker / video to get
// an MP4 video, converted with the bundled ../ffmpeg binary.
// Static stickers become a 3-second still video. Max 30s, max ~1024px.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const B = require("../utils/bigPack");

const MAX_INPUT = 32 * 1024 * 1024;

function quotedContent(msg) {
    const q = B.quotedMessage(msg);
    if (!q) return null;
    let m = q.message;
    for (let d = 0; d < 4 && m && typeof m === "object"; d++) {
        if (m.stickerMessage || m.videoMessage || m.imageMessage || m.documentMessage) return m;
        const inner = (m.ephemeralMessage && m.ephemeralMessage.message) ||
            (m.viewOnceMessage && m.viewOnceMessage.message) ||
            (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) ||
            (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message);
        if (!inner) return m;
        m = inner;
    }
    return m;
}

function run(bin, args) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, { timeout: 90000, maxBuffer: 4 * 1024 * 1024 },
            (e, _stdout, stderr) => e ? reject(new Error(String(stderr || e.message).slice(-400))) : resolve());
    });
}

module.exports = B.safe("tovideo",
    "GIF/sticker/video to MP4. Reply to media: .tovideo",
    async (sock, msg, sender) => {
        const content = quotedContent(msg);
        const media = content && (content.videoMessage || content.stickerMessage ||
            content.imageMessage ||
            (content.documentMessage && /^(video|image)\//.test(content.documentMessage.mimetype || "")
                ? content.documentMessage : null));
        if (!media) {
            return B.send(sock, msg, sender,
                "🎬 Reply to a GIF, sticker or video and type .tovideo, friend.");
        }
        const buf = await B.downloadQuoted(sock, msg);
        if (!buf || !buf.length) throw new Error("download empty");
        if (buf.length > MAX_INPUT) {
            return B.send(sock, msg, sender, "❌ That file is too big, friend (files over 32MB can't be converted).");
        }
        const isStill = !!content.stickerMessage && !content.stickerMessage.isAnimated ||
            !!content.imageMessage;
        const ext = content.stickerMessage ? "webp"
            : (media.mimetype || "").includes("gif") ? "gif"
            : (media.mimetype || "").includes("png") ? "png"
            : (media.mimetype || "").includes("jpeg") ? "jpg" : "mp4";

        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gay-tovideo-"));
        try {
            const inPath = path.join(tmp, `in.${ext}`);
            const outPath = path.join(tmp, "out.mp4");
            fs.writeFileSync(inPath, buf);
            const bundled = path.join(__dirname, "..", "ffmpeg");
            const bin = fs.existsSync(bundled) ? bundled : "ffmpeg";
            const vf = "scale='min(1024,iw)':-2:flags=lanczos,fps=30,format=yuv420p";
            const encode = ["-an", "-c:v", "libx264", "-profile:v", "baseline",
                "-pix_fmt", "yuv420p", "-crf", "26", "-movflags", "+faststart", outPath];
            try {
                if (isStill) {
                    await run(bin, ["-y", "-loop", "1", "-i", inPath, "-t", "3",
                        "-vf", vf, ...encode]);
                } else {
                    await run(bin, ["-y", "-i", inPath, "-t", "30", "-vf", vf, ...encode]);
                }
            } catch (e) {
                if (ext !== "webp") throw e;
                // Bundled ffmpeg cannot decode animated WebP (ANIM/ANMF
                // chunks unsupported — verified live in mock test), so
                // extract frames with sharp and encode the frame sequence.
                console.error("[tovideo] ffmpeg webp failed, sharp frames:", e.message.slice(-120));
                const sharp = require("sharp");
                const meta = await sharp(buf, { animated: true }).metadata();
                const pages = Math.min(meta.pages || 1, 120);
                if (pages > 1) {
                    for (let i = 0; i < pages; i++) {
                        const frame = await sharp(buf, { page: i }).png().toBuffer();
                        fs.writeFileSync(path.join(tmp,
                            `f${String(i).padStart(3, "0")}.png`), frame);
                    }
                    const delays = (meta.delay || []).filter(d => d > 0);
                    const avgMs = delays.length
                        ? delays.reduce((a, b) => a + b, 0) / delays.length : 100;
                    const fps = Math.max(1, Math.min(30, Math.round(1000 / avgMs)));
                    await run(bin, ["-y", "-framerate", String(fps),
                        "-i", path.join(tmp, "f%03d.png"), "-t", "30",
                        "-vf", vf, ...encode]);
                } else {
                    await run(bin, ["-y", "-loop", "1", "-i", inPath, "-t", "3",
                        "-vf", vf, ...encode]);
                }
            }
            const video = fs.readFileSync(outPath);
            if (!video.length) throw new Error("ffmpeg produced empty file");
            await sock.sendMessage(sender, {
                video, mimetype: "video/mp4", caption: "🎬 Your video is ready, friend",
            }, { quoted: msg });
        } catch (e) {
            console.error("[tovideo] failed:", e.message);
            await B.send(sock, msg, sender,
                "❌ That media couldn't be converted to video, friend. Try another GIF/sticker.");
        } finally {
            try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_e) {}
        }
    });
