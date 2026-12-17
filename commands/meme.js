// meme.js — .meme <prompt> | <top text> | <bottom text>
// AI image with classic meme text. No prompt = random community meme.
const { generateImageBuffer } = require("../tools");

const RANDOM = [
    ["funny cat wearing sunglasses", "WHEN THE BOSS ASKS", "IT'S DONE"],
    ["man laughing at phone", "IN THE GROUP", "I'M THE ONLY ONE AWAKE"],
    ["dog looking serious", "I TOLD YOU", "CLEAR IT"],
    ["baby making funny face", "WHEN THE WIFI", "GOES DOWN"],
    ["monkey thinking", "THE CODE WORKS", "NO IDEA HOW"],
    ["cat sleeping on keyboard", "WORK TIME", "NAP TIME"],
    ["man shrugging funny", "NO MONEY", "BUT FULL STYLE"],
    ["owl staring at camera", "3 AM", "ME AND MY PHONE"],
];

function escXml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function addMemeText(imgBuf, top, bottom) {
    const sharp = require("sharp");
    const meta = await sharp(imgBuf).metadata();
    const w = meta.width || 1024;
    const h = meta.height || 1024;
    const size = Math.max(28, Math.round(w / 14));
    const line = (text, y) => text
        ? `<text x="50%" y="${y}" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${size}" fill="white" stroke="black" stroke-width="${Math.max(3, size / 9)}" paint-order="stroke">${escXml(text.toUpperCase())}</text>`
        : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
        line(top, size + 16) + line(bottom, h - 24) + `</svg>`;
    return sharp(imgBuf).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 88 }).toBuffer();
}

module.exports = {
    name: "meme",
    description: "Generate a meme. Usage: .meme <prompt> | <top> | <bottom>",
    async execute(sock, msg, sender, args) {
        let prompt, top, bottom;
        if (!args.length) {
            [prompt, top, bottom] = RANDOM[Math.floor(Math.random() * RANDOM.length)];
        } else {
            const parts = args.join(" ").split("|").map((s) => s.trim());
            prompt = parts[0].slice(0, 200);
            top = (parts[1] || "").slice(0, 60);
            bottom = (parts[2] || "").slice(0, 60);
        }
        try {
            await sock.sendPresenceUpdate("composing", sender).catch(() => {});
            const img = await generateImageBuffer(prompt + ", funny meme photo");
            const meme = (top || bottom) ? await addMemeText(img, top, bottom) : img;
            await sock.sendMessage(sender, {
                image: meme, caption: `😂 ${prompt}`,
            }, { quoted: msg });
        } catch (e) {
            console.error("[meme] failed:", e.message);
            await sock.sendMessage(sender, {
                text: /402/.test(e.message)
                    ? "⏳ Image limit — try again in a minute."
                    : "❌ Could not create the meme. Please try again.",
            }, { quoted: msg });
        }
    },
};
