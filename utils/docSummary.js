// utils/docSummary.js — AUTOMATIC document summary (user order
// 2026-12-07). Any PDF/TXT/DOCX document sent in an allow-listed
// group gets a short Londonn Urdu summary as a quoted reply. No
// command needed. Failures are logged + swallowed (plain note only
// when the file type is supported but extraction fails).
let downloadMediaMessage = null;
try {
    ({ downloadMediaMessage } = require("@whiskeysockets/baileys"));
} catch (_e) { downloadMediaMessage = null; }
const { chat } = require("../aiCombo");

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 12000;
const THROTTLE_MS = 10000;
const DOWNLOAD_TIMEOUT_MS = 25000;
const lastAt = new Map();

function extractDocumentMessage(message) {
    let content = message;
    for (let depth = 0; depth < 4 && content && typeof content === "object"; depth++) {
        if (content.documentMessage) return content.documentMessage;
        if (content.ephemeralMessage?.message) { content = content.ephemeralMessage.message; continue; }
        if (content.viewOnceMessage?.message) { content = content.viewOnceMessage.message; continue; }
        if (content.viewOnceMessageV2?.message) { content = content.viewOnceMessageV2.message; continue; }
        if (content.documentWithCaptionMessage?.message) { content = content.documentWithCaptionMessage.message; continue; }
        return null;
    }
    return null;
}

function docKind(doc) {
    const mime = String(doc.mimetype || "").toLowerCase();
    const name = String(doc.fileName || "").toLowerCase();
    if (mime.startsWith("image/")) return null; // sticker-maker's job
    if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
    if (mime.includes("wordprocessingml") || name.endsWith(".docx")) return "docx";
    if (mime.startsWith("text/") || /\.(txt|md|csv|log)$/.test(name)) return "text";
    return null;
}

async function extractText(kind, buffer) {
    if (kind === "text") return buffer.toString("utf8");
    if (kind === "pdf") {
        // Require the lib directly: pdf-parse's index.js reads a test
        // PDF at load time when module.parent is undefined.
        const pdfParse = require("pdf-parse/lib/pdf-parse.js");
        const out = await pdfParse(buffer);
        return out.text || "";
    }
    if (kind === "docx") {
        const mammoth = require("mammoth");
        const out = await mammoth.extractRawText({ buffer });
        return out.value || "";
    }
    return "";
}

async function tryDocSummary(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig) {
    try {
        if (!isGroup || !msg.message || (msg.key && msg.key.fromMe)) return false;
        const doc = extractDocumentMessage(msg.message);
        if (!doc) return false;
        const kind = docKind(doc);
        if (!kind) return false;
        if (!(await isAllowedGroup(sock, sender, loadAutoReplyConfig()))) return false;
        const now = Date.now();
        if (now - (lastAt.get(sender) || 0) < THROTTLE_MS) return true;
        lastAt.set(sender, now);
        const size = Number(doc.fileLength || 0);
        if (size > MAX_DOC_BYTES) {
            await sock.sendMessage(sender, {
                text: "📄 This document is bigger than 10MB, I cannot summarise it."
            }, { quoted: msg });
            return true;
        }
        console.log(`[doc-summary] ${kind} document in ${sender} (${doc.fileName || "no name"})`);
        const buffer = await Promise.race([
            downloadMediaMessage(msg, "buffer", {}),
            new Promise((_, rej) => setTimeout(() => rej(new Error("download timed out")), DOWNLOAD_TIMEOUT_MS)),
        ]);
        let text = (await extractText(kind, buffer)).replace(/\s+/g, " ").trim();
        if (!text || text.length < 40) {
            await sock.sendMessage(sender, {
                text: "📄 Could not extract text from this document — it looks like a scanned/photo PDF."
            }, { quoted: msg });
            return true;
        }
        if (text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS);
        const summary = await chat([
            { role: "system", content: "You are a helpful assistant. Always summarise the document in English only, even if the document is in Urdu or Hindi. Keep it short: first the main point in one line, then 3-5 bullet points. Nothing extra." },
            { role: "user", content: `Summarise this document in English:\n\n${text}` },
        ]);
        if (!summary || !String(summary).trim()) throw new Error("empty summary");
        await sock.sendMessage(sender, {
            text: `📄 Summary:\n${String(summary).trim()}`
        }, { quoted: msg });
        console.log(`[doc-summary] sent summary in ${sender}`);
        return true;
    } catch (e) {
        console.log("[doc-summary] failed:", e.message);
        return true; // document was ours to handle; don't fall through
    }
}

module.exports = { tryDocSummary, extractDocumentMessage, docKind };
