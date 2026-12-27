// utils/voiceText.js — AUTOMATIC voice-note -> text (user order
// 2026-12-07: "Voice note ko text mein auto", Londonn Urdu correct).
// Any voice note in an allow-listed group is transcribed and sent
// back as text in correct Londonn Urdu. Transcription routes, in
// order: NVIDIA nemotron omni audio input (key already in env),
// Pollinations whisper (needs POLLINATION_API_KEY), Groq whisper
// (needs GROQ_API_KEY). If no route works the bot stays silent in
// the group and only logs — no error spam per voice note.
let downloadMediaMessage = null;
try {
    ({ downloadMediaMessage } = require("@whiskeysockets/baileys"));
} catch (_e) { downloadMediaMessage = null; }
const { chat } = require("../aiCombo");
const { getGroupSettings } = require("./settings");

const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const THROTTLE_MS = 5000;
const DOWNLOAD_TIMEOUT_MS = 25000;
const lastAt = new Map();
let warnedNoRoute = false;

function extractAudioMessage(message) {
    let content = message;
    for (let depth = 0; depth < 4 && content && typeof content === "object"; depth++) {
        if (content.audioMessage) return content.audioMessage;
        if (content.ephemeralMessage?.message) { content = content.ephemeralMessage.message; continue; }
        if (content.viewOnceMessage?.message) { content = content.viewOnceMessage.message; continue; }
        if (content.viewOnceMessageV2?.message) { content = content.viewOnceMessageV2.message; continue; }
        return null;
    }
    return null;
}

const TRANSCRIBE_PROMPT =
    "This is a voice note. Listen to every word carefully and write what was said, in English only. " +
    "Do not guess, do not invent words, and skip anything you cannot hear. " +
    "If Urdu, Hindi or any other language was spoken, translate it into English. Keep the trigger \"gay\" or \"g\" if Hope Bot is being addressed. " +
    "Write only what was said, in English, with no extra sentence, heading or explanation. " +
    "If the audio cannot be understood, write only: [could not understand]";

async function transcribeNvidia(buffer) {
    const key = process.env.AI_API_KEY_2;
    if (!key) return null;
    const baseUrl = process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions";
    const model = process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
    const b64 = buffer.toString("base64");
    const attempts = [
        [{ type: "text", text: TRANSCRIBE_PROMPT },
         { type: "input_audio", input_audio: { data: b64, format: "ogg" } }],
        [{ type: "text", text: TRANSCRIBE_PROMPT },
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
            if (!res.ok) {
                const errText = await res.text().catch(() => "");
                console.log("[voice-text] nvidia HTTP", res.status, errText.slice(0, 200));
                continue;
            }
            const data = await res.json();
            const text = String(data?.choices?.[0]?.message?.content || "").trim();
            if (text) return text;
        } catch (e) {
            console.log("[voice-text] nvidia failed:", e.message);
        }
    }
    return null;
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
        if (!res.ok) {
            console.log("[voice-text] whisper api HTTP", res.status, url);
            return null;
        }
        const data = await res.json();
        return String(data.text || "").trim() || null;
    } catch (e) {
        console.log("[voice-text] whisper api failed:", e.message);
        return null;
    }
}

// Whisper often returns Urdu script; convert to correct Londonn Urdu.
async function toLondonnUrdu(text) {
    // Always correct: Whisper Londonn Urdu spellings are often wrong
    // ("Gaye kaseho" for "Gay, kaise ho", user report 2026-12-07).
    try {
        const out = await chat([
            { role: "system", content: "You only translate. Rewrite the text in English only — do not change the meaning, do not add or remove anything. "
            + "If the text is already English, return it unchanged. "
            + "The bot name is Hope Bot — if \"gaye\" or \"gai\" was heard and it means calling the bot, write \"gay\". "
            + "Give only the English text, no explanation." },
            { role: "user", content: text },
        ]);
        return (out && String(out).trim()) || text;
    } catch (_e) { return text; }
}

// HARD OFF (owner order 2026-12-27: "voice note off karo").
// No auto transcript, no spoken reply. .voice/.tts commands unaffected.
const VOICE_NOTE_HARD_OFF = true;
async function tryVoiceText(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig) {
    if (VOICE_NOTE_HARD_OFF) return false;
    try {
        if (!isGroup || !msg.message || (msg.key && msg.key.fromMe)) return false;
        const audio = extractAudioMessage(msg.message);
        if (!audio) return false;
        if (!(await isAllowedGroup(sock, sender, loadAutoReplyConfig()))) return false;
        const now = Date.now();
        if (now - (lastAt.get(sender) || 0) < THROTTLE_MS) return true;
        lastAt.set(sender, now);
        if (Number(audio.fileLength || 0) > MAX_AUDIO_BYTES) return true;
        console.log(`[voice-text] voice note in ${sender} (${audio.seconds || "?"}s)`);
        const buffer = await Promise.race([
            downloadMediaMessage(msg, "buffer", {}),
            new Promise((_, rej) => setTimeout(() => rej(new Error("download timed out")), DOWNLOAD_TIMEOUT_MS)),
        ]);
        // Whisper first (accurate); NVIDIA audio only as fallback.
        let text = await transcribeWhisperApi(buffer,
            "https://api.groq.com/openai/v1/audio/transcriptions",
            process.env.GROQ_API_KEY, "whisper-large-v3-turbo");
        if (!text) text = await transcribeWhisperApi(buffer,
            "https://gen.pollinations.ai/v1/audio/transcriptions",
            process.env.POLLINATION_API_KEY, "openai/whisper-large-v3-turbo");
        if (!text) text = await transcribeNvidia(buffer);
        if (!text) {
            if (!warnedNoRoute) {
                warnedNoRoute = true;
                console.log("[voice-text] no transcription route worked (NVIDIA audio / POLLINATION_API_KEY / GROQ_API_KEY)");
            }
            return true;
        }
        text = await toLondonnUrdu(text); // always: fixes spellings too
        if (getGroupSettings(sender).voiceText !== false) {
            await sock.sendMessage(sender, { text: `🎙️ Voice note:\n${text}` }, { quoted: msg });
        } else {
            console.log("[voice-text] text off by toggle, transcript not sent");
        }
        console.log(`[voice-text] sent transcript in ${sender}`);
        return text; // caller may voice-reply when addressed
    } catch (e) {
        console.log("[voice-text] failed:", e.message);
        return true;
    }
}

module.exports = { tryVoiceText, extractAudioMessage };
