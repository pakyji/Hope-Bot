// textstyle.js — Unicode text styles (mathematical alphanumeric + symbols).
// Usage: .textstyle <text>            -> the same text in all styles
//        .textstyle <style> <text>    -> just one style, e.g. .textstyle bold Hello
//        .textstyle list              -> style names
// Note: these styles apply to A-Z/a-z/0-9; Urdu/Arabic/emoji stay as
// they are (Unicode has no styled variants for them).
const B = require("../utils/bigPack");

// Build a mapper from code-point bases; exceptions = {char: codePoint}.
function mathStyle(upperBase, lowerBase, digitBase, exceptions) {
    const ex = exceptions || {};
    return (text) => [...String(text)].map(ch => {
        if (ex[ch] != null) return String.fromCodePoint(ex[ch]);
        const c = ch.codePointAt(0);
        if (upperBase && c >= 65 && c <= 90) return String.fromCodePoint(upperBase + c - 65);
        if (lowerBase && c >= 97 && c <= 122) return String.fromCodePoint(lowerBase + c - 97);
        if (digitBase && c >= 48 && c <= 57) return String.fromCodePoint(digitBase + c - 48);
        return ch;
    }).join("");
}
function tableStyle(upper, lower, digits) {
    return (text) => [...String(text)].map(ch => {
        const c = ch.codePointAt(0);
        if (upper && c >= 65 && c <= 90) return [...upper][c - 65] || ch;
        if (lower && c >= 97 && c <= 122) return [...lower][c - 97] || ch;
        if (digits && c >= 48 && c <= 57) return [...digits][c - 48] || ch;
        return ch;
    }).join("");
}
function combining(mark) {
    return (text) => [...String(text)].map(ch => ch === " " ? ch : ch + mark).join("");
}

const STYLES = {
    bold:        mathStyle(0x1D400, 0x1D41A, 0x1D7CE),
    italic:      mathStyle(0x1D434, 0x1D44E, null, { h: 0x210E }),
    bolditalic:  mathStyle(0x1D468, 0x1D482, null),
    script:      mathStyle(0x1D49C, 0x1D4B6, null,
                    { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B,
                      e: 0x212F, g: 0x210A, o: 0x2134 }),
    boldscript:  mathStyle(0x1D4D0, 0x1D4EA, null),
    fraktur:     mathStyle(0x1D504, 0x1D51E, null,
                    { C: 0x212D, H: 0x210C, I: 0x2111, R: 0x211C, Z: 0x2128 }),
    boldfraktur: mathStyle(0x1D56C, 0x1D586, null),
    double:      mathStyle(0x1D538, 0x1D552, 0x1D7D8,
                    { C: 0x2102, H: 0x210D, N: 0x2115, P: 0x2119, Q: 0x211A, R: 0x211D, Z: 0x2124 }),
    sans:        mathStyle(0x1D5A0, 0x1D5BA, 0x1D7E2),
    sansbold:    mathStyle(0x1D5D4, 0x1D5EE, 0x1D7EC),
    sansitalic:  mathStyle(0x1D608, 0x1D622, null),
    sansbolditalic: mathStyle(0x1D63C, 0x1D656, null),
    mono:        mathStyle(0x1D670, 0x1D68A, 0x1D7F6),
    circled:     mathStyle(0x24B6, 0x24D0, null, { 0: 0x24EA, 1: 0x2460, 2: 0x2461, 3: 0x2462, 4: 0x2463,
                    5: 0x2464, 6: 0x2465, 7: 0x2466, 8: 0x2467, 9: 0x2468 }),
    fullwidth:   mathStyle(0xFF21, 0xFF41, 0xFF10),
    smallcaps:   tableStyle("ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡxʏᴢ",
                            "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡxʏᴢ", null),
    superscript: tableStyle("ᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾꟴᴿˢᵀᵁⱽᵂˣʸᶻ",
                            "ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖ𐞥ʳˢᵗᵘᵛʷˣʸᶻ", "⁰¹²³⁴⁵⁶⁷⁸⁹"),
    upside:      (text) => [...tableStyle("∀ᙠƆᗡƎℲ⅁HIᒋꓘ⅂WNOԀΌᴚS⊥∩ΛMX⅄Z",
                            "ɐqɔpǝɟƃɥᴉɾʞןɯuodbɹsʇnʌʍxʎz", "0ƖᄅƐㄣϛ9ㄥ86")(text)].reverse().join(""),
    strikethrough: combining("̶"),
    underline:   combining("̲"),
    spaced:      (text) => [...String(text)].join(" "),
    reverse:     (text) => [...String(text)].reverse().join(""),
};
const ALIASES = { b: "bold", i: "italic", bi: "bolditalic", cursive: "script",
    gothic: "fraktur", doublestruck: "double", outline: "double", monospace: "mono",
    typewriter: "mono", bubble: "circled", wide: "fullwidth", small: "smallcaps",
    super: "superscript", strike: "strikethrough", flip: "upside", flipped: "upside" };

module.exports = B.safe("textstyle",
    "Convert text to Unicode styles. Usage: .textstyle <text> or .textstyle bold <text>",
    async (sock, msg, sender, args) => {
        const names = Object.keys(STYLES);
        if (!args.length || String(args[0]).toLowerCase() === "list") {
            return B.send(sock, msg, sender,
                "✍️ *Text Styles*\n\n" +
                "• `.textstyle <text>` — all styles at once\n" +
                "• `.textstyle <style> <text>` — just one style\n\n" +
                `Styles: ${names.join(", ")}\n\nExample: \`.textstyle script community\`\n` +
                "_Styles apply to English A-Z/a-z/0-9; Urdu/emoji stay as they are._");
        }
        let styleKey = String(args[0]).toLowerCase().replace(/[-_]/g, "");
        styleKey = ALIASES[styleKey] || styleKey;
        if (STYLES[styleKey] && args.length > 1) {
            const text = args.slice(1).join(" ").slice(0, 500);
            return B.send(sock, msg, sender, STYLES[styleKey](text));
        }
        const text = args.join(" ").slice(0, 120);
        if (!/[A-Za-z0-9]/.test(text)) {
            return B.send(sock, msg, sender,
                "✍️ This text has no English letters/digits, friend — Unicode styles only apply to A-Z/a-z/0-9. " +
                "If you want a decorated style, try `.fancytext` — it adds a design around any text.");
        }
        const lines = [`✍️ Styles for *${text}*:`, ""];
        for (const name of names) lines.push(`${name}: ${STYLES[name](text)}`);
        lines.push("", "_For just one style: `.textstyle <style> <text>`_");
        return B.send(sock, msg, sender, lines.join("\n"));
    });
