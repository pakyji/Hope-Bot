// fancytext.js — decorative fancy versions of a text (styled letters +
// ornamental wrappers). Works on any text: wrappers apply to any script,
// letter styling applies to A-Z/a-z/0-9.
// Usage:.fancytext <text> -> numbered fancy variants
//.fancytext <n> <text> -> only variant number n
const B = require("../utils/bigPack");

function mathStyle(upperBase, lowerBase, digitBase, exceptions) {
const ex = exceptions || {};
return (text) => [...String(text)].map(ch => {
if (ex[ch]!= null) return String.fromCodePoint(ex[ch]);
const c = ch.codePointAt(0);
if (upperBase && c >= 65 && c <= 90) return String.fromCodePoint(upperBase + c - 65);
if (lowerBase && c >= 97 && c <= 122) return String.fromCodePoint(lowerBase + c - 97);
if (digitBase && c >= 48 && c <= 57) return String.fromCodePoint(digitBase + c - 48);
return ch;
}).join("");
}
const script = mathStyle(0x1D49C, 0x1D4B6, null,
{ B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B,
e: 0x212F, g: 0x210A, o: 0x2134});
const boldScript = mathStyle(0x1D4D0, 0x1D4EA, null);
const fraktur = mathStyle(0x1D504, 0x1D51E, null, { C: 0x212D, H: 0x210C, I: 0x2111, R: 0x211C, Z: 0x2128});
const boldFraktur = mathStyle(0x1D56C, 0x1D586, null);
const doubleStruck = mathStyle(0x1D538, 0x1D552, 0x1D7D8,
{ C: 0x2102, H: 0x210D, N: 0x2115, P: 0x2119, Q: 0x211A, R: 0x211D, Z: 0x2124});
const sansBold = mathStyle(0x1D5D4, 0x1D5EE, 0x1D7EC);
const circled = mathStyle(0x24B6, 0x24D0, null,
{ 0: 0x24EA, 1: 0x2460, 2: 0x2461, 3: 0x2462, 4: 0x2463, 5: 0x2464, 6: 0x2465, 7: 0x2466, 8: 0x2467, 9: 0x2468});
const fullwidth = mathStyle(0xFF21, 0xFF41, 0xFF10);
const smallCaps = (text) => [...String(text)].map(ch => {
const table = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡxʏᴢ";
const c = ch.codePointAt(0);
if (c >= 65 && c <= 90) return [...table][c - 65] || ch;
if (c >= 97 && c <= 122) return [...table][c - 97] || ch;
return ch;
}).join("");

// Each variant: [label, transform]. Wrappers use the styled text inside.
const VARIANTS = [
["Syndicate royal", t => `꧁༺ ${script(t)} ༻꧂`],
["Bold script crown", t => `👑 ${boldScript(t)} 👑`],
["Fraktur dark", t => `⚔️ ${fraktur(t)} ⚔️`],
["Bold fraktur", t => `༒ ${boldFraktur(t)} ༒`],
["Double struck", t => `« ${doubleStruck(t)} »`],
["Sans bold stars", t => `★彡 ${sansBold(t)} 彡★`],
["Script hearts", t => `♡ ${script(t)} ♡`],
["Circled bubbles", t => circled(t)],
["Fullwidth wide", t => `『 ${fullwidth(t)} 』`],
["Small caps clean", t => `• ${smallCaps(t)} •`],
["Sparkle script", t => `✨ ${script(t)} ✨`],
["Boxed bold", t => `▛ ${sansBold(t)} ▟`],
["Arrows", t => `➤ ${boldScript(t)} ➤`],
["Wave", t => `~ ${script(t)} ~`],
["Fire fraktur", t => `🔥 ${boldFraktur(t)} 🔥`],
];

module.exports = B.safe("fancytext",
"Fancy decorative text. Usage: .fancytext <text> or .fancytext <number> <text>",
async (sock, msg, sender, args) => {
if (!args.length) {
return B.send(sock, msg, sender,
"✨ *Fancy Text*\n\n• `.fancytext <text>` — all fancy designs\n" +
"• `.fancytext <number> <text>` — just one design\n\nExample: `.fancytext Syndicate` or `.fancytext 1 Syndicate`");
}
//.fancytext <n> <text>
const n = Number(args[0]);
if (Number.isInteger(n) && n >= 1 && n <= VARIANTS.length && args.length > 1) {
const text = args.slice(1).join(" ").slice(0, 300);
return B.send(sock, msg, sender, VARIANTS[n - 1][1](text));
}
const text = args.join(" ").slice(0, 80);
const lines = [`✨ *${text}* — fancy designs:`, ""];
VARIANTS.forEach(([label, fn], i) => {
lines.push(`${i + 1}. ${fn(text)} _(${label})_`);
});
lines.push("", "_Pick your favourite number: `.fancytext <number> <text>` — you will get only that design, easy to copy._");
return B.send(sock, msg, sender, lines.join("\n"));
});
