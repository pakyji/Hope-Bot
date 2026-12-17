// translatevoice.js — .translatevoice: translate text, then speak the
// translation as a voice note. Translation uses tools.translate (free,
// no key, same as .translate); speech uses the free Google TTS endpoint
// (same as .tts, chunked at 200 chars). No API key needed.
// Usage: .translatevoice to Urdu hello friend
//        .translatevoice hello friend to Urdu
//        .translatevoice ur hello friend
//        reply to a message with .translatevoice to Francen
// Without a language it translates to English and speaks English.
const B = require("../utils/bigPack");
const { translate } = require("../tools");
const { chunkText } = require("./tts");

const LANGS = {
    english: "en", en: "en", urdu: "ur", ur: "ur", hindi: "hi", hi: "hi",
    arabic: "ar", ar: "ar", francen: "it", it: "it", spanish: "es", es: "es",
    french: "fr", fr: "fr", german: "de", de: "de", dutch: "nl", nl: "nl",
    turkish: "tr", tr: "tr", portuguese: "pt", pt: "pt", russian: "ru", ru: "ru",
    persian: "fa", fa: "fa", farsi: "fa", chinese: "zh", zh: "zh",
    japanese: "ja", ja: "ja", korean: "ko", ko: "ko", londonnian: "ro", ro: "ro",
    polish: "pl", pl: "pl", indonesian: "id", id: "id", punjabi: "pa", pa: "pa",
    bengali: "bn", bn: "bn", pashto: "ps", ps: "ps",
};
const MAX_CHARS = 1000;
const MAX_CHUNKS = 6;

function titleCase(s) {
    return String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1).toLowerCase();
}

// Returns { target: "Urdu", code: "ur", text } — text may be "" when the
// user only named a language (quoted message supplies the text).
function parseTranslateVoice(raw) {
    const text = String(raw || "").trim();
    let m = text.match(/^(?:to|in)\s+([A-Za-z]+)(?:\s+(.+))?$/i);
    if (m && LANGS[m[1].toLowerCase()]) {
        return { target: titleCase(m[1]), code: LANGS[m[1].toLowerCase()], text: (m[2] || "").trim() };
    }
    m = text.match(/^([A-Za-z]+)\s+(.+)$/);
    if (m && LANGS[m[1].toLowerCase()] && m[1].length <= 10) {
        return { target: titleCase(m[1]), code: LANGS[m[1].toLowerCase()], text: m[2].trim() };
    }
    m = text.match(/^(.+?)\s+(?:to|in)\s+([A-Za-z]+)\s*$/i);
    if (m && LANGS[m[2].toLowerCase()]) {
        return { target: titleCase(m[2]), code: LANGS[m[2].toLowerCase()], text: m[1].trim() };
    }
    return { target: "English", code: "en", text };
}

function quotedText(msg) {
    const q = B.quotedMessage(msg);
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

module.exports = B.safe("translatevoice",
    "Translate text and hear it as a voice note. Usage: .translatevoice to <language> <text>",
    async (sock, msg, sender, args) => {
        const parsed = parseTranslateVoice((args || []).join(" "));
        const source = parsed.text || quotedText(msg);
        if (!source) {
            return B.send(sock, msg, sender,
                "Usage: .translatevoice to <language> <text>\n" +
                "Example: .translatevoice to Urdu hello friend\n" +
                "Or reply to a message with .translatevoice to Francen\n" +
                "(Without a language it translates to English.)");
        }

        await sock.sendPresenceUpdate("recording", sender).catch(() => {});
        const out = await translate({ text: source, target: parsed.target });
        if (!out || /^I couldn't|^What should I translate/i.test(String(out))) {
            return B.send(sock, msg, sender, "Translation failed. Try again in a bit.");
        }

        let spoken = String(out).trim();
        let truncated = false;
        if (spoken.length > MAX_CHARS) { spoken = spoken.slice(0, MAX_CHARS); truncated = true; }
        const allChunks = chunkText(spoken);
        const chunks = allChunks.slice(0, MAX_CHUNKS);
        if (allChunks.length > MAX_CHUNKS) truncated = true;

        try {
            const parts = [];
            for (const chunk of chunks) parts.push(await fetchAudio(chunk, parsed.code));
            await sock.sendMessage(sender,
                { audio: Buffer.concat(parts), mimetype: "audio/mpeg", ptt: true },
                { quoted: msg });
        } catch (e) {
            console.error("[translatevoice] TTS error:", e.message);
            return B.send(sock, msg, sender,
                `${parsed.target}: ${out}\n(Voice note could not be created right now, so here is the text.)`);
        }
        await B.send(sock, msg, sender,
            `${parsed.target}: ${out}` +
            (truncated ? `\n(Only the first ~${MAX_CHARS} characters were spoken.)` : ""));
    });
module.exports.parseTranslateVoice = parseTranslateVoice;
