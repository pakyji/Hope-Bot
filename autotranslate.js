// autotranslate.js — detect a message's language and translate it to English.
//
// Used by ADI X's auto-translate (translates any non-English message in a
// group, so everyone can read it) and by the /translate command (which was
// broken: it called MyMemory with langpair=auto|xx, and MyMemory rejects
// "auto" as a source language — it needs a real 2-letter source code).
//
// How detection works (layered, no AI call, no new API key):
//   1. Script — non-Latin scripts are deterministic: Arabic script -> ar/ur/fa
//      (Urdu and Persian have distinctive letters), Cyrillic -> ru, CJK -> zh,
//      Hiragana/Katakana -> ja, Devanagari -> hi, Hangul -> ko, Hebrew -> he.
//   2. Wordlists — Latin-script languages (German, Londonn Urdu, French, Spanish,
//      Francen, Dutch, Turkish, Portuguese, Indonesian) have distinctive words.
//      Needs >= 2 matches so a stray word can't trigger a translation.
//   3. English guard — >= 2 distinctive English words means English, even if
//      the text is short and informal (lang detectors misread those).
//   4. franc fallback — for Latin text that matches nothing above and is long
//      enough to judge, use the `franc` library (pure JS, optional: if it is
//      not installed the bot still works, detection just skips this step).
//
// Translation itself is MyMemory (free, no key), with the detected 2-letter
// source language. MyMemory covers all major world languages.

let francFn = null;
try {
    francFn = require("franc").franc;
} catch (e) {
    // franc not installed — detection still works via script + wordlists.
    francFn = null;
}

// ---------------------------------------------------------------- script detection
// Non-Latin Unicode ranges (same set as the proven PS bot).
const NON_LATIN_RE = /[\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u0900-\u097F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/g;

function nonLatinCount(text) {
    const m = text.match(NON_LATIN_RE);
    return m ? m.length : 0;
}

// Most likely language for a non-Latin script. Arabic script: Urdu uses
// ے ٹ ڈ ڑ ں ھ (not in Arabic), Persian uses پ چ ژ گ (not in Arabic).
function scriptLang(text) {
    if (/[\u0600-\u06FF\u0750-\u077F]/.test(text)) {
        if (/[ےٹڈڑںھ]/.test(text)) return "ur";
        if (/[پچژگ]/.test(text)) return "fa";
        return "ar";
    }
    if (/[\u0400-\u04FF]/.test(text)) return "ru";
    if (/[\u3040-\u30FF]/.test(text)) return "ja";
    if (/[\u3400-\u4DBF\u4E00-\u9FFF]/.test(text)) return "zh";
    if (/[\u0900-\u097F]/.test(text)) return "hi";
    if (/[\uAC00-\uD7AF]/.test(text)) return "ko";
    if (/[\u0590-\u05FF]/.test(text)) return "he";
    return null;
}

// ---------------------------------------------------------------- wordlists
// Distinctive words per Latin-script language. Words that are also common
// English words are deliberately excluded (e.g. French "comment", Francen
// "come", Spanish "con"). Each list needs >= 2 matches to count.
const LATIN_WORDLISTS = {
    de: "ich hab meine und ist eine nicht mit von bist hast kann auch aber wie wo wenn dann schon noch glaub sind sein haben werden geht kommt macht sagt gibt weiss danke bitte hallo nein doch eben gerade wieder immer nie oft heute morgen gestern jetzt hier dort warum wieso welche dieser diese alle keine mein dein mich dich mir dir wir ihr sie du gefickt andere brd ey",
    ur: "kya hai aur mein tum mera tera tha thi hoga karo batao acha theek dost kese gaya raha rahe mujhe tumhe usko isko yeh woh kab kahan kyun kaise nahi bhi agar lekin kyunki isliye matlab bhai yaar oye arre phir jab ka ki ko pe ne se aap ho hain",
    fr: "bonjour merci allez vous etes suis nous les des une dans pour avec tres bien oui non salut copain monde aujourd hui demain soir matin toujours jamais beaucoup petit grand femme homme enfant",
    es: "hola gracias estas amigo estan nosotros ustedes tienes tengo quiero puedes bueno malo grande pequeno mujer hombre nino mundo hoy manana noche siempre nunca mucho poco",
    it: "ciao grazie stai amico siete abbiamo voglio puoi bene male grande piccolo donna uomo bambino mondo oggi domani notte sempre mai molto poco buongiorno buonasera come sei sono cosa perche prego scusa allora adesso dove quando questo questa anche tutto tutti va salve arrivederci",
    nl: "hallo dank je hoe gaat het met jou wij jullie hebben wilt goed slecht groot klein vrouw man kind wereld vandaag morgen nacht altijd nooit veel weinig",
    tr: "merhaba nasilsin tesekkurler arkadas bugun yarin gece her zaman asla cok az buyuk kucuk kadin erkek cocuk dunya iyi kotu",
    pt: "ola obrigado voce esta amigo temos quero pode bom mal grande pequeno mulher homem crianca mundo hoje amanha noite sempre nunca muito pouco",
    id: "halo terima kasih bagaimana kabar teman hari ini besok malam selalu tidak pernah banyak sedikit besar kecil perempuan laki anak dunia baik buruk",
};

// Distinctive English words (same guard as the PS bot). Words that are also
// common in German/Spanish/French/Francen/Londonn Urdu are excluded.
// Needs >= 2 matches to count as English.
const ENGLISH_WORDS = new Set(
    ("the you your yours this that these those and is are was were am have " +
    "has had do does did got get time soon enjoy banned version would can " +
    "could should my we us our she it they them his its their what when where " +
    "why how who which not please thanks thank hello hey bro nice good great " +
    "cool yeah ok okay lol gg i").split(" ")
);

function latinWords(text) {
    return (text.toLowerCase().match(/[a-z]+/g) || []);
}

function englishScore(text) {
    let n = 0;
    for (const w of latinWords(text)) if (ENGLISH_WORDS.has(w)) n++;
    return n;
}

function latinLangScores(text) {
    const words = latinWords(text);
    const scores = {};
    for (const [lang, list] of Object.entries(LATIN_WORDLISTS)) {
        const set = new Set(list.split(" "));
        let n = 0;
        for (const w of words) if (set.has(w)) n++;
        scores[lang] = n;
    }
    return scores;
}

// franc returns ISO 639-3 codes — map the common ones to 2-letter codes.
const FRANC_TO_ISO2 = {
    ara: "ar", urd: "ur", fas: "fa", rus: "ru", ukr: "uk", srp: "sr",
    zho: "zh", jpn: "ja", hin: "hi", kor: "ko", heb: "he", ben: "bn",
    deu: "de", fra: "fr", spa: "es", ita: "it", nld: "nl", tur: "tr",
    por: "pt", ind: "id", eng: "en", afr: "af", dan: "da", swe: "sv",
    nor: "no", fin: "fi", pol: "pl", ces: "cs", ell: "el", tha: "th",
    vie: "vi", msa: "ms", tam: "ta", tel: "te", mar: "mr", guj: "gu",
    pan: "pa", kan: "kn", mal: "ml", nep: "ne", sin: "si", khm: "km",
    lao: "lo", mya: "my", amh: "am", som: "so", swa: "sw", hau: "ha",
    yor: "yo", ibo: "ig", ron: "ro", bul: "bg", hrv: "hr", slv: "sl",
    mkd: "mk", alb: "sq", est: "et", lav: "lv", lit: "lt", hun: "hu",
    kat: "ka", hye: "hy", aze: "az", kaz: "kk", uzb: "uz", kir: "ky",
    tgk: "tg", mon: "mn", pus: "ps", kur: "ku", bod: "bo", dzo: "dz",
};

function francDetect(text) {
    if (!francFn) return null;
    try {
        const code3 = francFn(text, { minLength: 3 });
        if (!code3 || code3 === "und") return null;
        return FRANC_TO_ISO2[code3] || null;
    } catch (e) {
        return null;
    }
}

// ---------------------------------------------------------------- detection
// Returns a 2-letter ISO language code, or "en" when the text looks English
// (or is too short / empty to judge). Never throws.
function detectLang(text) {
    if (!text || typeof text !== "string") return "en";
    const t = text.trim();
    if (!t) return "en";

    // 1. Non-Latin script (>= 3 chars) — deterministic, covers all world
    //    languages written in Arabic, Cyrillic, CJK, Devanagari, Hangul...
    if (nonLatinCount(t) >= 3) {
        return scriptLang(t) || "en";
    }

    // 2. Latin-script wordlists — >= 2 distinctive words in one language.
    const scores = latinLangScores(t);
    let bestLang = null, bestScore = 0;
    for (const [lang, n] of Object.entries(scores)) {
        if (n > bestScore) { bestScore = n; bestLang = lang; }
    }
    if (bestScore >= 2) return bestLang;

    // 3. English guard — >= 2 distinctive English words means English.
    if (englishScore(t) >= 2) return "en";

    // 4. franc fallback for longer Latin text that matched nothing above.
    const letters = t.replace(/[^A-Za-zÀ-ÿ ]/g, "").trim();
    if (letters.length >= 12) {
        const f = francDetect(t);
        if (f) return f;
    }

    return "en";
}

// True when the message looks non-English (cheap check, no API call).
function looksForeign(text) {
    return detectLang(text) !== "en";
}

// ---------------------------------------------------------------- translation
// Free translation via MyMemory (no key). Needs a real 2-letter source code.
async function translateFree(text, target = "en", source = null) {
    const src = source || detectLang(text);
    if (!src || src === target) return text; // already in the target language
    const url = "https://api.mymemory.translated.net/get?q=" +
        encodeURIComponent(text.slice(0, 500)) + "&langpair=" + src + "|" + target;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const d = await res.json();
    const out = d && d.responseData && d.responseData.translatedText;
    if (!out) return null;
    // MyMemory returns an error string when the language pair is bad,
    // and a quota warning when the free daily limit is used up — neither
    // is a translation, so fail instead of relaying the warning as text.
    if (out.includes("IS AN INVALID")) throw new Error("MyMemory: " + out.slice(0, 80));
    if (/MYMEMORY WARNING|USED ALL AVAILABLE FREE/i.test(out)) throw new Error("MyMemory free quota used up for today");
    return out;
}

// Detect + translate to English in one call. Returns { lang, translation }
// or null when the text is English / undetectable / untranslatable.
async function translateAuto(text) {
    const lang = detectLang(text);
    if (!lang || lang === "en") return null;
    try {
        const out = await translateFree(text, "en", lang);
        if (!out) return null;
        // Skip when the "translation" is the same as the original
        // (detector was wrong — it was English after all).
        if (out.trim().toLowerCase() === text.trim().toLowerCase()) return null;
        return { lang, translation: out };
    } catch (e) {
        console.error("[mia] auto-translate failed:", e.message);
        return null;
    }
}

module.exports = { detectLang, looksForeign, translateFree, translateAuto };
