// utils/convertText.js — shared engines for the convert commands
// (.pdf2text .img2text .ocr2 .voice2text). Reuses the same routes
// as the automatic features: NVIDIA omni vision for OCR
// (utils/ocrText.js), Groq/Pollinations Whisper then NVIDIA audio
// for transcription (utils/voiceText.js), pdf-parse for PDFs
// (utils/docSummary.js). English-only output, except .ocr2 which
// keeps the original script. Honest failure: returns null when no
// route is configured/working — callers say so, never fake text.
const { chat } = require("../aiCombo");

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

// Find a media node (imageMessage / audioMessage / documentMessage)
// in a message, unwrapping ephemeral/view-once/caption wrappers.
function findNode(message, kinds) {
    let m = message;
    for (let i = 0; i < 4 && m && typeof m === "object"; i++) {
        for (const k of kinds) if (m[k]) return { kind: k, node: m[k] };
        m = (m.ephemeralMessage && m.ephemeralMessage.message) ||
            (m.viewOnceMessage && m.viewOnceMessage.message) ||
            (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) ||
            (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message) ||
            null;
    }
    return null;
}

async function ocrImage(buffer, mimetype, opts) {
    const key = process.env.AI_API_KEY_2;
    if (!key || !buffer || !buffer.length) return null;
    const keepOriginal = !!(opts && opts.keepOriginal);
    const langHint = String((opts && opts.langHint) || "").trim();
    const baseUrl = process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions";
    const model = process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
    const mime = /^image\/(jpeg|png|webp)$/.test(mimetype || "") ? mimetype : "image/jpeg";
    const prompt = keepOriginal
        ? "Extract the text written in this image exactly as written, in its original language and script. " +
          (langHint ? `The text is mainly in ${langHint}. ` : "") +
          "Keep line breaks. Give only the image text, no heading, explanation or extra sentence. " +
          "If there is no text in the image, write only: [no text]"
        : "Extract the text written in this image. " +
          "Output it in English only: if the text is in Urdu, Hindi or any other language, translate it into English. " +
          "Give only the image text in English, no heading, explanation or extra sentence. " +
          "If there is no text in the image, write only: [no text]";
    try {
        const res = await fetch(baseUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
            body: JSON.stringify({
                model,
                messages: [{
                    role: "user",
                    content: [
                        { type: "text", text: prompt },
                        { type: "image_url", image_url: { url: `data:${mime};base64,${buffer.toString("base64")}` } },
                    ],
                }],
                temperature: 0.2, max_tokens: 2048,
            }),
            signal: AbortSignal.timeout(90000),
        });
        if (!res.ok) { console.log("[convert-ocr] api HTTP", res.status); return null; }
        const data = await res.json();
        return String((data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "").trim() || null;
    } catch (e) {
        console.log("[convert-ocr] failed:", e.message);
        return null;
    }
}

async function transcribeWhisperApi(buffer, url, key, model) {
    if (!key) return null;
    try {
        const form = new FormData();
        form.append("file", new Blob([buffer], { type: "audio/ogg" }), "voice.ogg");
        form.append("model", model);
        form.append("prompt", "This voice note may be in Urdu, Londonn Urdu, Hindi or English. Transcribe the exact words.");
        const res = await fetch(url, {
            method: "POST",
            headers: { "Authorization": `Bearer ${key}` },
            body: form,
            signal: AbortSignal.timeout(90000),
        });
        if (!res.ok) { console.log("[convert-voice] whisper HTTP", res.status, url); return null; }
        const data = await res.json();
        return String(data.text || "").trim() || null;
    } catch (e) {
        console.log("[convert-voice] whisper failed:", e.message);
        return null;
    }
}

async function transcribeNvidia(buffer) {
    const key = process.env.AI_API_KEY_2;
    if (!key) return null;
    const baseUrl = process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions";
    const model = process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
    const prompt =
        "This is a voice note. Listen to every word carefully and write what was said, in English only. " +
        "Do not guess, do not invent words, and skip anything you cannot hear. " +
        "If Urdu, Hindi or any other language was spoken, translate it into English. " +
        "Write only what was said, in English, with no extra sentence, heading or explanation. " +
        "If the audio cannot be understood, write only: [could not understand]";
    const b64 = buffer.toString("base64");
    const attempts = [
        [{ type: "text", text: prompt },
         { type: "input_audio", input_audio: { data: b64, format: "ogg" } }],
        [{ type: "text", text: prompt },
         { type: "audio_url", audio_url: { url: `data:audio/ogg;base64,${b64}` } }],
    ];
    for (const content of attempts) {
        try {
            const res = await fetch(baseUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
                body: JSON.stringify({
                    model,
                    messages: [{ role: "user", content }],
                    temperature: 0, max_tokens: 2048,
                }),
                signal: AbortSignal.timeout(90000),
            });
            if (!res.ok) { console.log("[convert-voice] nvidia HTTP", res.status); continue; }
            const data = await res.json();
            const text = String((data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "").trim();
            if (text) return text;
        } catch (e) {
            console.log("[convert-voice] nvidia failed:", e.message);
        }
    }
    return null;
}

async function toEnglish(text) {
    try {
        const out = await chat([
            { role: "system", content: "You only translate. Rewrite the text in English only — do not change the meaning, do not add or remove anything. " +
            "If the text is already English, return it unchanged. Give only the English text, no explanation." },
            { role: "user", content: text },
        ]);
        return (out && String(out).trim()) || text;
    } catch (_e) { return text; }
}

// Whisper first (accurate); NVIDIA audio only as fallback.
async function transcribeAudio(buffer) {
    if (!buffer || !buffer.length) return null;
    let text = await transcribeWhisperApi(buffer,
        "https://api.groq.com/openai/v1/audio/transcriptions",
        process.env.GROQ_API_KEY, "whisper-large-v3-turbo");
    if (!text) text = await transcribeWhisperApi(buffer,
        "https://gen.pollinations.ai/v1/audio/transcriptions",
        process.env.POLLINATION_API_KEY, "openai/whisper-large-v3-turbo");
    if (text) return toEnglish(text);
    return transcribeNvidia(buffer);
}

async function pdfText(buffer) {
    // Require the lib directly: pdf-parse's index.js reads a test
    // PDF at load time when module.parent is undefined.
    const pdfParse = require("pdf-parse/lib/pdf-parse.js");
    const out = await pdfParse(buffer);
    return { text: String(out.text || "").trim(), pages: out.numpages || 0 };
}

module.exports = {
    findNode, ocrImage, transcribeAudio, pdfText,
    MAX_IMAGE_BYTES, MAX_AUDIO_BYTES, MAX_PDF_BYTES,
};
