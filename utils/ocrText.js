// utils/ocrText.js — AUTOMATIC image -> text (user order
// 2026-12-07: "Image se text parna"). Runs alongside the sticker
// maker: every group image still becomes a sticker, and when the
// image actually contains readable text (>= MIN_TEXT_CHARS) the bot
// also sends that text. Urdu text comes back in correct Londonn Urdu.
// Engine: NVIDIA nemotron omni vision (key already in env).
let downloadMediaMessage = null;
try {
    ({ downloadMediaMessage } = require("@whiskeysockets/baileys"));
} catch (_e) { downloadMediaMessage = null; }
const { getGroupSettings } = require("./settings");

const MIN_TEXT_CHARS = 25;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const THROTTLE_MS = 5000;
const DOWNLOAD_TIMEOUT_MS = 25000;
const lastAt = new Map();

function extractImageMessage(message) {
    let content = message;
    for (let depth = 0; depth < 4 && content && typeof content === "object"; depth++) {
        if (content.imageMessage) return content.imageMessage;
        if (content.ephemeralMessage?.message) { content = content.ephemeralMessage.message; continue; }
        if (content.viewOnceMessage?.message) { content = content.viewOnceMessage.message; continue; }
        if (content.viewOnceMessageV2?.message) { content = content.viewOnceMessageV2.message; continue; }
        if (content.documentWithCaptionMessage?.message) { content = content.documentWithCaptionMessage.message; continue; }
        return null;
    }
    return null;
}

const OCR_PROMPT =
    "Extract the text written in this image. " +
    "Output it in English only: if the text is in Urdu, Hindi or any other language, translate it into English. " +
    "Give only the image text in English, no heading, explanation or extra sentence. " +
    "If there is no text in the image, write only: [no text]";

async function ocrNvidia(buffer, mimetype) {
    const key = process.env.AI_API_KEY_2;
    if (!key) return null;
    const baseUrl = process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions";
    const model = process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
    const mime = /^image\/(jpeg|png|webp)$/.test(mimetype || "") ? mimetype : "image/jpeg";
    try {
        const res = await fetch(baseUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
            body: JSON.stringify({
                model,
                messages: [{
                    role: "user",
                    content: [
                        { type: "text", text: OCR_PROMPT },
                        { type: "image_url", image_url: { url: `data:${mime};base64,${buffer.toString("base64")}` } },
                    ],
                }],
                temperature: 0.2, max_tokens: 2048,
            }),
            signal: AbortSignal.timeout(90000),
        });
        if (!res.ok) {
            console.log("[ocr] nvidia HTTP", res.status);
            return null;
        }
        const data = await res.json();
        return String(data?.choices?.[0]?.message?.content || "").trim() || null;
    } catch (e) {
        console.log("[ocr] nvidia failed:", e.message);
        return null;
    }
}

async function tryOcrText(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig) {
    // View-once image text is never read out (owner order 2026-12-27).
    const _m = (msg && msg.message) || {};
    if (_m.viewOnceMessage || _m.viewOnceMessageV2 || _m.viewOnceMessageV2Extension || (_m.imageMessage && _m.imageMessage.viewOnce)) return false;
    try {
        if (!isGroup || !msg.message || (msg.key && msg.key.fromMe)) return false;
        const image = extractImageMessage(msg.message);
        if (!image) return false;
        if (!(await isAllowedGroup(sock, sender, loadAutoReplyConfig()))) return false;
        if (!getGroupSettings(sender).ocrText) return false; // toggle: "gay ocr on/off"
        const now = Date.now();
        if (now - (lastAt.get(sender) || 0) < THROTTLE_MS) return false;
        lastAt.set(sender, now);
        if (Number(image.fileLength || 0) > MAX_IMAGE_BYTES) return false;
        const buffer = await Promise.race([
            downloadMediaMessage(msg, "buffer", {}),
            new Promise((_, rej) => setTimeout(() => rej(new Error("download timed out")), DOWNLOAD_TIMEOUT_MS)),
        ]);
        const text = await ocrNvidia(buffer, image.mimetype);
        if (!text || text.includes("[no text]") || text.length < MIN_TEXT_CHARS) {
            console.log(`[ocr] no usable text in image in ${sender}`);
            return false;
        }
        await sock.sendMessage(sender, { text: `🖼️ Image text:\n${text}` }, { quoted: msg });
        console.log(`[ocr] sent image text in ${sender} (${text.length} chars)`);
        return true;
    } catch (e) {
        console.log("[ocr] failed:", e.message);
        return false;
    }
}

module.exports = { tryOcrText, extractImageMessage };
