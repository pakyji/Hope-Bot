// menu.js — premium community menu. Fresh local GIF every open (unlimited,
// no external service), rotating premium font styles, never same twice.
const fs = require("node:fs");
const path = require("node:path");
const menuGif = require("../utils/menuGif");
const { countCommands } = require("../utils/commandCount");

// Premium fonts only — no fullwidth/circled/outline.
const FONTS = ["sansbold", "sansbolditalic", "mono", "smallcaps", "bold"];
function fontify(text, font) {
    const maps = {
        sansbold: [0x1D5D4, 0x1D5EE, 0x1D7EC],
        sansbolditalic: [0x1D63C, 0x1D656, null],
        mono: [0x1D670, 0x1D68A, 0x1D7F6],
        bold: [0x1D400, 0x1D41A, 0x1D7CE],
    };
    if (font === "smallcaps") {
        const sc = { a:"ᴀ",b:"ʙ",c:"ᴄ",d:"ᴅ",e:"ᴇ",f:"ꜰ",g:"ɢ",h:"ʜ",i:"ɪ",j:"ᴊ",k:"ᴋ",l:"ʟ",m:"ᴍ",n:"ɴ",o:"ᴏ",p:"ᴘ",q:"ǫ",r:"ʀ",s:"ꜱ",t:"ᴛ",u:"ᴜ",v:"ᴠ",w:"ᴡ",x:"x",y:"ʏ",z:"ᴢ" };
        return text.split("").map(c => sc[c.toLowerCase()] || c).join("");
    }
    const m = maps[font] || maps.sansbold;
    return text.split("").map(c => {
        if (c >= "A" && c <= "Z") return String.fromCodePoint(m[0] + c.charCodeAt(0) - 65);
        if (c >= "a" && c <= "z") return String.fromCodePoint(m[1] + c.charCodeAt(0) - 97);
        if (c >= "0" && c <= "9" && m[2]) return String.fromCodePoint(m[2] + c.charCodeAt(0) - 48);
        return c;
    }).join("");
}
let lastStyle = -1, lastFont = -1, lastVideo = "";
function videoPool() {
    try {
        const dir = path.join(__dirname, "..", "assets", "menu-videos");
        return fs.readdirSync(dir).filter(f => f.endsWith(".mp4")).sort();
    } catch (_e) { return []; }
}
let videoBag = [];
function pickVideo() {
    const files = videoPool();
    if (!files.length) return null;
    videoBag = videoBag.filter(f => files.includes(f));
    if (!videoBag.length) {
        videoBag = [...files];
        for (let i = videoBag.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [videoBag[i], videoBag[j]] = [videoBag[j], videoBag[i]];
        }
        if (videoBag.length > 1 && videoBag[videoBag.length - 1] === lastVideo)
            [videoBag[0], videoBag[videoBag.length - 1]] = [videoBag[videoBag.length - 1], videoBag[0]];
    }
    const f = videoBag.pop();
    lastVideo = f;
    return { file: f, buffer: fs.readFileSync(path.join(__dirname, "..", "assets", "menu-videos", f)) };
}
function nextIdx(len, last) { let i; do { i = Math.floor(Math.random() * len); } while (len > 1 && i === last); return i; }
function menuText(font) {
    const H = (t) => fontify(t, font);
    return `HOPE BOT
${H("HOPE BOT")}
━━━━━━━━━━━━
${H(`${countCommands()} Commands`)}

${H("AI & Chat")}
.ai  .ask  .image  .translate

${H("Media & Download")}
.reel  .song  .sticker  .gifmaker

${H("Group & Admin")}
.tagall  .kick  .welcome  .antilink

${H("Fun & Games")}
.joke  .quiz  .roast  .8ball  .rps

${H("Tools & Info")}
.weather  .search  .calc  .ping  .qr
.remind  .screenshot  .currency
.t  .t2  .t3  .d  .ps  .owner  .bridge
.bschedule  .autotranslate  .psrelay  .tstickers
.song  .pin  .all

${H("Economy & Levels")}
.balance  .daily  .shop  .rank

━━━━━━━━━━━━
${H("Full list")} » .help
${H("One command")} » .help <name>

Just say hope, and it gets done.
♥ Support: github.com/sponsors/pakyji
`;
}
const MENU = menuText("sansbold");
module.exports = {
    name: "menu",
    description: "Show the premium Hope Bot menu (fresh GIF style every time)",
    MENU, FONTS, fontify, menuText,
    async execute(sock, msg, sender) {
        const si = menuGif.pickStyleIndex(lastStyle); lastStyle = si;
        const fi = nextIdx(FONTS.length, lastFont); lastFont = fi;
        const styleName = menuGif.STYLES[si][0];
        const caption = menuText(FONTS[fi]);
        try {
            await sock.sendPresenceUpdate("composing", sender).catch(() => {});
            let video = null, source = "local";
            // Menu always from the Marvel heroes / Fast & Furious racing
            // video pool (shuffle rotation, never same twice in a row).
            // Local GIF render is only a fallback if the pool is empty.
            const v = pickVideo();
            if (v) { video = v.buffer; source = `video:${v.file}`; }
            if (!video) {
                try {
                    video = await Promise.race([
                        menuGif.renderMenuGif(si, fi),
                        new Promise((_, rej) => setTimeout(() => rej(new Error("local render timeout")), 10000)),
                    ]);
                } catch (e) {
                    console.error("[menu] local render failed:", e.message);
                }
            }
            if (!video) {
                const videoPath = path.join(__dirname, "..", "assets", "menu.mp4");
                if (fs.existsSync(videoPath)) { video = fs.readFileSync(videoPath); source = "assets/menu.mp4"; }
            }
            if (video) await sock.sendMessage(sender, { video, caption, gifPlayback: true }, { quoted: msg });
            else await sock.sendMessage(sender, { text: caption }, { quoted: msg });
            console.log(`[menu] style=${styleName} font=${FONTS[fi]} source=${source} bytes=${video ? video.length : 0}`);
        } catch (e) {
            console.error("[menu] failed:", e.message);
            await sock.sendMessage(sender, { text: caption }, { quoted: msg }).catch(() => {});
        }
    },
};
