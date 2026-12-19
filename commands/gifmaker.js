// gifmaker.js — unlimited GIF maker (free, no quota in bot; small
// per-user cooldown only so the server does not crash under spam).
// Usage: .gifmaker <style> <prompt>   e.g. .gifmaker anime cute cat hero
//        .gifmaker styles            list styles
// Styles animate locally with bundled ffmpeg (zoom/pan/pulse/shake per style).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const B = require("../utils/bigPack");
const { generateImageBuffer } = require("../tools");
const { execFile } = require("node:child_process");

const STYLES = {
    anime: ["vibrant anime style, cel shading, expressive eyes", "zoom"],
    fighting: ["epic fighting anime scene, dynamic action pose, energy aura, speed lines", "shake"],
    developing: ["software developer workspace, code on screens, modern desk, neon glow", "pan"],
    coding: ["programmer coding at night, glowing code editor, dark room, cinematic", "pan"],
    github: ["GitHub profile page style UI, dark theme, contribution graph, repositories list, clean interface screenshot style", "pan"],
    whatsapp: ["WhatsApp chat screen style UI, green chat bubbles, phone interface, clean mobile UI", "zoom"],
    Muse: ["Muse AI chat interface style, elegant dark UI, glowing assistant orb, futuristic", "pulse"],
    londonntic: ["londonntic scene, soft golden light, roses, dreamy atmosphere", "zoom"],
    ghibli: ["Studio Ghibli inspired hand-painted animation, lush nature, whimsical, soft colors", "pan"],
    manga: ["black and white manga panel, ink line art, screentone shading, dramatic", "shake"],
    animeheroes: ["anime heroes team posing heroically, capes, dramatic sky, shonen style", "pulse"],
    marvel: ["superhero comic movie style, heroic pose, city skyline, cinematic lighting", "pulse"],
    cartoon: ["bright flat 2D kids cartoon, bold outlines, big expressive eyes, saturated colors", "zoom"],
    sasha: ["cute cartoon girl character, big eyes, pastel colors, kawaii cartoon style", "zoom"],
    realistic: ["ultra realistic photographic, DSLR photo, cinematic realism, detailed", "zoom"],
    neon: ["neon cyberpunk, glowing signs, rain city", "pulse"],
    retro: ["retro vintage film, grain, old cinema", "pan"],
    mafia: ["mafia boss, dark suit, rain city, cinematic noir", "zoom"],
    gaming: ["gaming setup, RGB lights, esports arena, neon", "shake"],
};
const lastUse = new Map();
let running = 0;
function run(bin, args) {
    return new Promise((resolve, reject) => execFile(bin, args, { timeout: 90000 }, (e) => (e ? reject(e) : resolve())));
}
function filterFor(effect) {
    const base = "scale=1024:1024:force_original_aspect_ratio=increase,crop=1024:1024,";
    if (effect === "shake") return `${base}zoompan=z='1.15':d=96:x='iw/2-(iw/zoom/2)+random(1)*8-4':y='ih/2-(ih/zoom/2)+random(1)*8-4':s=512x512:fps=24`;
    if (effect === "pan") return `${base}zoompan=z='1.2':d=96:x='(iw-iw/zoom)*on/96':y='ih/2-(ih/zoom/2)':s=512x512:fps=24`;
    if (effect === "pulse") return `${base}zoompan=z='1.12+0.08*sin(on/6)':d=96:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=512x512:fps=24`;
    return `${base}zoompan=z='min(zoom+0.0015,1.25)':d=96:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=512x512:fps=24`;
}
module.exports = B.safe("gifmaker", "Unlimited GIF maker, many styles. Usage: .gifmaker <style> <prompt>", async (sock, msg, sender, args) => {
    const first = String(args[0] || "").toLowerCase();
    if (!args.length || first === "styles" || first === "style" || first === "list") {
        return B.send(sock, msg, sender,
            "🎞️ *GIF Maker — unlimited, free*\n\nStyles: " + Object.keys(STYLES).join(", ") +
            "\n\nUsage: .gifmaker anime cute cat hero\n.gifmaker fighting two warriors clash\n.gifmaker github my profile page\n\nNote: there is no quota in the bot, just a short cooldown so spam does not crash the server.");
    }
    let style = "anime", promptArgs = args;
    if (STYLES[first]) { style = first; promptArgs = args.slice(1); }
    const prompt = promptArgs.join(" ").slice(0, 180);
    if (!prompt) return B.send(sock, msg, sender, `Usage: .gifmaker ${style} <what to create>`);
    const user = B.userKey(msg, sender);
    const now = Date.now();
    if (now - (lastUse.get(user) || 0) < 15000) return B.send(sock, msg, sender, "⏳ A GIF is already being made — wait 15 seconds and try again. It is unlimited; the server just needs a breather.");
    if (running >= 2) return B.send(sock, msg, sender, "⏳ 2 GIFs are being made right now. Please try again in a little while.");
    lastUse.set(user, now); running++;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gay-gifmaker-"));
    try {
        await sock.sendPresenceUpdate("composing", sender).catch(() => {});
        const [suffix, effect] = STYLES[style];
        const img = await generateImageBuffer(`${prompt}, ${suffix}`);
        const inPath = path.join(tmp, "in.img"), outPath = path.join(tmp, "out.mp4");
        fs.writeFileSync(inPath, img);
        const ffmpeg = path.join(__dirname, "..", "ffmpeg");
        const bin = fs.existsSync(ffmpeg) ? ffmpeg : "ffmpeg";
        await run(bin, ["-y", "-loop", "1", "-i", inPath, "-vf", filterFor(effect),
            "-t", "4", "-an", "-c:v", "libx264", "-profile:v", "baseline",
            "-pix_fmt", "yuv420p", "-crf", "26", "-movflags", "+faststart", outPath]);
        const video = fs.readFileSync(outPath);
        await sock.sendMessage(sender, { video, gifPlayback: true, caption: `🎞️ ${style}: ${prompt}` }, { quoted: msg });
    } catch (e) {
        console.error("[gifmaker] failed:", e.message);
        await B.send(sock, msg, sender, /402/.test(e.message)
            ? "⏳ Image service limit — please try again in a minute."
            : "❌ The GIF could not be created. Please try again.");
    } finally {
        running--;
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_e) {}
    }
});
module.exports.STYLES = STYLES;
