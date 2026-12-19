// gif.js — .gif <prompt>: AI image animated as auto-play GIF (zoom effect).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { generateImageBuffer } = require("../tools");

function run(bin, args) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, { timeout: 60000 }, (e) => (e ? reject(e) : resolve()));
    });
}

module.exports = {
    name: "gif",
    description: "Generate an animated GIF. Usage: .gif <what to create>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return sock.sendMessage(sender, {
                text: "Usage: .gif <what to create>\nExample: .gif mafia boss in rain city",
            }, { quoted: msg });
        }
        const prompt = args.join(" ").slice(0, 200);
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gay-gif-"));
        try {
            await sock.sendPresenceUpdate("composing", sender).catch(() => {});
            const img = await generateImageBuffer(prompt);
            const inPath = path.join(tmp, "in.img");
            const outPath = path.join(tmp, "out.mp4");
            fs.writeFileSync(inPath, img);
            const ffmpeg = path.join(__dirname, "..", "ffmpeg");
            const bin = fs.existsSync(ffmpeg) ? ffmpeg : "ffmpeg";
            await run(bin, [
                "-y", "-loop", "1", "-i", inPath,
                "-vf", "scale=1024:1024:force_original_aspect_ratio=increase,crop=1024:1024," +
                    "zoompan=z='min(zoom+0.0015,1.25)':d=96:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=512x512:fps=24",
                "-t", "4", "-an", "-c:v", "libx264", "-profile:v", "baseline",
                "-pix_fmt", "yuv420p", "-crf", "26", "-movflags", "+faststart", outPath,
            ]);
            const video = fs.readFileSync(outPath);
            await sock.sendMessage(sender, {
                video, gifPlayback: true, caption: `🎞️ ${prompt}`,
            }, { quoted: msg });
        } catch (e) {
            console.error("[gif] failed:", e.message);
            await sock.sendMessage(sender, {
                text: /402/.test(e.message)
                    ? "⏳ Image limit — please try again in a minute."
                    : "❌ The GIF could not be created. Please try again.",
            }, { quoted: msg });
        } finally {
            try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_e) {}
        }
    },
};
