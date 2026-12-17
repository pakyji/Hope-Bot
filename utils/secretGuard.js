// secretGuard.js — key-like text detection (2026-12-17 screenshot bug:
// .addkey command message was deleted by the bot, then anti-delete
// reposted it with the API key visible). Secret-looking messages must
// never be cached, reposted, stored or logged.
const PATTERNS = [
    /^[.,]?\s*(addkey|removekey)\b/i,
    /\bAQ\.[A-Za-z0-9_-]{10,}/,               // Gemini
    /\bAIza[A-Za-z0-9_-]{10,}/,               // Google
    /\bsk-(proj-|or-|bl-|ant-)?[A-Za-z0-9_-]{10,}/, // OpenAI/OpenRouter/BazaarLink/Anthropic
    /\bsk_[A-Za-z0-9_-]{10,}/,
    /\bnvapi-[A-Za-z0-9_-]{10,}/,             // NVIDIA
    /\bgsk_[A-Za-z0-9_-]{10,}/,               // Groq
    /\bxpl_[A-Za-z0-9_-]{10,}/,               // Experiential
    /\bci_live_[A-Za-z0-9_-]{10,}/,           // CheaperInference
    /\bgh[pousr]_[A-Za-z0-9]{10,}/,           // GitHub
    /\bgithub_pat_[A-Za-z0-9_]{10,}/,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}/,         // Slack
    /\bAKIA[A-Z0-9]{12,}/,                    // AWS
    /\bGAY[0-9]?~[A-Za-z0-9+/=_-]{20,}/,      // SESSION_ID
];

function isSecretText(text) {
    const t = String(text || "");
    if (!t) return false;
    return PATTERNS.some((re) => re.test(t));
}

function scrubSecrets(text) {
    let t = String(text || "");
    for (const re of PATTERNS) {
        t = t.replace(new RegExp(re.source, "gi"), "[secret]");
    }
    return t;
}

module.exports = { isSecretText, scrubSecrets };
