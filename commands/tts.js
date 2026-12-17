// .tts — speak any text as a voice note (Google Translate TTS, free).
// NOTE: .voice answers a question via AI+ElevenLabs; .tts speaks YOUR text
// exactly as written, so it uses the free Google endpoint instead.
// Usage: .tts <text>              language auto-detected from script
//        .tts ur <text>           force language (ur/en/hi/ar/it/pa/...)
//        .tts urdu <text>         language name also works
// Google limit is 200 chars per request -> text is chunked automatically
// (max ~1000 chars / 6 chunks per command so one call can't spam).
const B = require("../utils/bigPack");

const LANGS = {
    ur: "ur", urdu: "ur", en: "en", english: "en", hi: "hi", hindi: "hi",
    ar: "ar", arabic: "ar", it: "it", francen: "it", pa: "pa", punjabi: "pa",
    fr: "fr", french: "fr", es: "es", spanish: "es", de: "de", german: "de",
    tr: "tr", turkish: "tr", bn: "bn", bengali: "bn", ps: "ps", pashto: "ps",
};
const MAX_CHARS = 1000;
const MAX_CHUNKS = 6;

function detectLang(text) {
    if (/[\u0600-\u06FF]/.test(text)) return "ur";       // Urdu/Arabic script
    if (/[\u0900-\u097F]/.test(text)) return "hi";       // Devanagari
    if (/[\u0980-\u09FF]/.test(text)) return "bn";       // Bengali
    return "en";
}

function chunkText(text, limit = 200) {
    const chunks = [];
    let rest = text.trim();
    while (rest.length > limit) {
        let cut = rest.lastIndexOf(". ", limit);
        if (cut < limit * 0.4) cut = rest.lastIndexOf(" ", limit);
        if (cut <= 0) cut = limit;
        chunks.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1).trim();
    }
    if (rest) chunks.push(rest);
    return chunks.filter(Boolean);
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

module.exports = B.safe("tts", "Text to voice note. Usage: .tts [lang] <text>", async (sock, msg, sender, args) => {
    if (!args.length) {
        return B.send(sock, msg, sender,
            "Usage: .tts <text>\nExample: .tts Hello friend\nTo set the language: .tts ur <text>  (ur/en/hi/ar/it/pa)");
    }
    let lang = null;
    let words = args.slice();
    const first = String(words[0]).toLowerCase().replace(/:$/, "");
    if (words.length > 1 && LANGS[first]) { lang = LANGS[first]; words = words.slice(1); }
    let text = words.join(" ").trim();
    if (!text) return B.send(sock, msg, sender, "❌ Type some text to speak, friend. Example: .tts hello friend");
    if (!lang) lang = detectLang(text);

    let truncated = false;
    if (text.length > MAX_CHARS) { text = text.slice(0, MAX_CHARS); truncated = true; }
    const chunks = chunkText(text).slice(0, MAX_CHUNKS);
    if (chunks.length === MAX_CHUNKS && chunkText(text).length > MAX_CHUNKS) truncated = true;

    await sock.sendPresenceUpdate("recording", sender).catch(() => {});
    let audio;
    try {
        const parts = [];
        for (const chunk of chunks) parts.push(await fetchAudio(chunk, lang));
        audio = Buffer.concat(parts);
    } catch (e) {
        console.error("[tts] error:", e.message);
        return B.send(sock, msg, sender, "❌ The voice note couldn't be created, friend (the TTS service isn't responding) — try again in a little while.");
    }
    await sock.sendMessage(sender, { audio, mimetype: "audio/mpeg", ptt: true }, { quoted: msg });
    if (truncated) {
        await B.send(sock, msg, sender, `ℹ️ That text was long, so only the first ~${MAX_CHARS} characters were spoken.`);
    }
});
module.exports.chunkText = chunkText;
module.exports.detectLang = detectLang;
