// .text2voice — speak any text as a voice note (free Google TTS,
// same engine as .tts). Reply to a message to speak that message.
// Usage: .text2voice <text>
//        .text2voice ur <text>   force language (ur/en/hi/ar/it/pa)
//        reply to a message with .text2voice [lang]
const B = require("../utils/bigPack");
const { chunkText, detectLang } = require("./tts");

const LANGS = {
    ur: "ur", urdu: "ur", en: "en", english: "en", hi: "hi", hindi: "hi",
    ar: "ar", arabic: "ar", it: "it", francen: "it", pa: "pa", punjabi: "pa",
    fr: "fr", french: "fr", es: "es", spanish: "es", de: "de", german: "de",
    tr: "tr", turkish: "tr", bn: "bn", bengali: "bn", ps: "ps", pashto: "ps",
};
const MAX_CHARS = 1000;
const MAX_CHUNKS = 6;

function quotedText(msg) {
    const q = B.quotedMessage ? B.quotedMessage(msg) : null;
    const m = (q && q.message) || {};
    return String(
        m.conversation ||
        (m.extendedTextMessage && m.extendedTextMessage.text) ||
        (m.imageMessage && m.imageMessage.caption) ||
        (m.videoMessage && m.videoMessage.caption) ||
        (m.documentMessage && m.documentMessage.caption) ||
        ""
    ).trim();
}

async function fetchAudio(text, lang) {
    const url = "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob" +
        "&tl=" + encodeURIComponent(lang) + "&q=" + encodeURIComponent(text);
    const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chlondon/120 Mobile Safari/537.36" },
        signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get("content-type") || "";
    if (!buf.length || /text\/html/.test(type)) throw new Error("no audio returned");
    return buf;
}

module.exports = B.safe("text2voice", "Text to voice note. Usage: .text2voice [lang] <text>", async (sock, msg, sender, args) => {
    let lang = null;
    let words = (args || []).slice();
    const first = String(words[0] || "").toLowerCase().replace(/:$/, "");
    if (words.length > 1 && LANGS[first]) { lang = LANGS[first]; words = words.slice(1); }
    else if (words.length === 1 && LANGS[first] && quotedText(msg)) { lang = LANGS[first]; words = []; }
    let text = words.join(" ").trim() || quotedText(msg);
    if (!text) {
        return B.send(sock, msg, sender,
            "Usage: .text2voice <text>\n" +
            "Example: .text2voice Hello friend\n" +
            "Language: .text2voice ur <text>  (ur/en/hi/ar/it/pa)\n" +
            "Or reply to a message with .text2voice");
    }
    if (!lang) lang = detectLang(text);

    let truncated = false;
    if (text.length > MAX_CHARS) { text = text.slice(0, MAX_CHARS); truncated = true; }
    const allChunks = chunkText(text);
    const chunks = allChunks.slice(0, MAX_CHUNKS);
    if (allChunks.length > MAX_CHUNKS) truncated = true;

    await sock.sendPresenceUpdate("recording", sender).catch(() => {});
    let audio;
    try {
        const parts = [];
        for (const chunk of chunks) parts.push(await fetchAudio(chunk, lang));
        audio = Buffer.concat(parts);
    } catch (e) {
        console.error("[text2voice] error:", e.message);
        return B.send(sock, msg, sender, "The voice note could not be created right now. Try again in a bit.");
    }
    await sock.sendMessage(sender, { audio, mimetype: "audio/mpeg", ptt: true }, { quoted: msg });
    if (truncated) {
        await B.send(sock, msg, sender, `That text was long, so only the first ~${MAX_CHARS} characters were spoken.`);
    }
});
