// autoTranslate.js — shared relay translation helper (bridge slice A).
//
// Contract (other bridge agents rely on this exact shape):
//   isEnabled()                  -> boolean (default OFF, persisted)
//   setEnabled(bool)             -> boolean (the new state, persisted)
//   maybeTranslate(text)         -> Promise<string>, never throws.
//     When enabled and the text looks non-English, returns the original
//     text with an English translation appended below it. When disabled,
//     English, too short, or translation fails, returns the original
//     text unchanged. URLs are kept intact (never sent through the
//     translator, restored verbatim in the translation line).
//
// State persists in utils/autoTranslateState.json (override with
// AUTO_TRANSLATE_STATE_PATH). Translation uses the same free route as
// .translatevoice: tools.translate -> autotranslate.translateFree
// (MyMemory, no key), with detectLang from ../autotranslate.js.
const fs = require("fs");
const path = require("path");

const STATE_PATH = process.env.AUTO_TRANSLATE_STATE_PATH ||
    path.join(__dirname, "autoTranslateState.json");

let cached = null; // null = not loaded yet
let translatorOverride = null; // test hook only

function load() {
    if (cached !== null) return cached;
    cached = false; // default OFF
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && typeof s.enabled === "boolean") cached = s.enabled;
    } catch (e) { /* missing/corrupt state = OFF, never crash */ }
    return cached;
}

function isEnabled() {
    return load();
}

function setEnabled(value) {
    cached = Boolean(value);
    try {
        const tmp = STATE_PATH + ".tmp-" + process.pid;
        fs.writeFileSync(tmp, JSON.stringify({ enabled: cached }) + "\n");
        fs.renameSync(tmp, STATE_PATH);
    } catch (e) {
        console.error("[autoTranslate] could not save state:", e.message);
    }
    return cached;
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

// Replace URLs with placeholders so the translator cannot mangle them.
function protectUrls(text) {
    const urls = [];
    const protectedText = String(text).replace(URL_RE, (u) => {
        urls.push(u);
        return "LINK" + urls.length + "PLACEHOLDER";
    });
    return { protectedText, urls };
}

function restoreUrls(text, urls) {
    let out = String(text || "");
    const missing = [];
    urls.forEach((u, i) => {
        const token = "LINK" + (i + 1) + "PLACEHOLDER";
        if (out.includes(token)) out = out.split(token).join(u);
        else missing.push(u);
    });
    // Translator dropped a placeholder: append the link verbatim so it
    // is never lost or corrupted.
    if (missing.length) out = (out + " " + missing.join(" ")).trim();
    return out;
}

async function defaultTranslate(text, sourceLang) {
    const { translateFree } = require("../autotranslate");
    return translateFree(text, "en", sourceLang);
}

async function maybeTranslate(text) {
    const original = text == null ? "" : String(text);
    try {
        if (!original.trim() || !isEnabled()) return original;
        const { protectedText, urls } = protectUrls(original);
        const stripped = protectedText.replace(/LINK\d+PLACEHOLDER/g, " ").trim();
        // Too short or no letters: nothing meaningful to translate.
        if (stripped.length < 3 || !/[A-Za-zÀ-ÿ\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(stripped)) {
            return original;
        }
        const { detectLang } = require("../autotranslate");
        const lang = detectLang(stripped);
        if (!lang || lang === "en") return original;
        const translate = translatorOverride || defaultTranslate;
        const out = await translate(protectedText.slice(0, 900), lang);
        if (!out || typeof out !== "string" || !out.trim()) return original;
        const translation = restoreUrls(out.trim(), urls);
        if (!translation || translation.toLowerCase() === original.trim().toLowerCase()) {
            return original;
        }
        return original + "\n🌐 EN: " + translation;
    } catch (e) {
        // Translation must never break a relay: fall back to the original.
        console.error("[autoTranslate] translation failed, relaying original:", e && e.message);
        return original;
    }
}

module.exports = {
    isEnabled,
    setEnabled,
    maybeTranslate,
    // Test hooks (not part of the relay contract).
    _setTranslator: (fn) => { translatorOverride = fn || null; },
    _resetCache: () => { cached = null; },
    _statePath: STATE_PATH,
};
