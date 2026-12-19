// stickerinfo.js — inspect a quoted sticker's WhatsApp message metadata.
// Usage: reply to a sticker with .stickerinfo        (metadata only, no download)
//        reply to a sticker with .stickerinfo full   (also downloads it and probes
//                                                     the actual WebP: size, pages, alpha, pack name)
// Pack name/author are NOT in the message metadata — they live in the WebP
// EXIF chunk inside the file, so they are only reported in `full` mode and
// only if actually found in the downloaded bytes. Nothing is guessed.
const B = require("../utils/bigPack");

function toNum(v) {
    if (v == null) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") { const n = Number(v); return Number.isFinite(n) ? n : null; }
    if (typeof v === "object" && "low" in v) { // protobuf Long
        const low = v.low >>> 0;
        const high = (v.high || 0) >>> 0;
        return high * 4294967296 + low;
    }
    return null;
}
function fmtBytes(n) {
    if (n == null) return null;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB (${n} B)`;
    return `${(n / 1024 / 1024).toFixed(2)} MB (${n} B)`;
}
// Unwrap ephemeral / view-once / document-with-caption wrappers.
function unwrap(message) {
    let content = message;
    const wrappers = [];
    for (let depth = 0; depth < 5 && content && typeof content === "object"; depth++) {
        const wrapKey = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2",
            "viewOnceMessageV2Extension", "documentWithCaptionMessage"]
            .find(k => content[k] && content[k].message);
        if (!wrapKey) break;
        wrappers.push(wrapKey);
        content = content[wrapKey].message;
    }
    return { content: content || {}, wrappers };
}
function withTimeout(promise, ms, label) {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms)),
    ]);
}

module.exports = B.safe("stickerinfo",
    "Info about a quoted sticker. Usage: reply to a sticker with .stickerinfo (or .stickerinfo full)",
    async (sock, msg, sender, args) => {
        const quoted = B.quotedMessage(msg);
        if (!quoted) {
            return B.send(sock, msg, sender,
                "🏷️ *Sticker Info*\n\nReply to / quote a sticker and type `.stickerinfo`, friend.\n" +
                "• `.stickerinfo` — type, size, dimensions, whether it is animated\n" +
                "• `.stickerinfo full` — also downloads the sticker and checks the actual WebP (pages, transparency, pack name if found in the file)");
        }
        const { content, wrappers } = unwrap(quoted.message);
        const st = content.stickerMessage;
        if (!st) {
            const type = Object.keys(content)[0] || "unknown";
            return B.send(sock, msg, sender,
                `ℹ️ This quoted message is not a sticker — it is a *${type}*.\nUse \`.mediainfo\` for info about it, friend.`);
        }

        const lines = ["🏷️ *Sticker Info*", ""];
        lines.push(`• Type: stickerMessage${wrappers.length ? ` (wrapped: ${wrappers.join(" → ")})` : ""}`);
        if (st.mimetype) lines.push(`• Format/MIME: ${st.mimetype}`);
        const size = toNum(st.fileLength);
        if (size != null) lines.push(`• Size: ${fmtBytes(size)}`);
        const w = toNum(st.width), h = toNum(st.height);
        if (w != null && h != null) lines.push(`• Dimensions: ${w} × ${h} px`);
        else lines.push("• Dimensions: not in the message metadata (the file can be checked with `.stickerinfo full`)");
        lines.push(`• Animated: ${st.isAnimated ? "yes 🎞️" : "no (static)"}`);
        if (st.isAvatar) lines.push("• Avatar sticker: yes");
        if (st.isAiSticker) lines.push("• AI sticker: yes");
        if (st.accessibilityLabel) lines.push(`• Label: ${String(st.accessibilityLabel).slice(0, 120)}`);
        const sentTs = toNum(st.stickerSentTs);
        if (sentTs) {
            const d = new Date(sentTs > 1e12 ? sentTs : sentTs * 1000);
            if (!Number.isNaN(d.getTime())) lines.push(`• Sticker sent: ${d.toISOString().replace("T", " ").slice(0, 19)} UTC`);
        }
        if (quoted.key && quoted.key.participant) {
            lines.push(`• Sender: ${String(quoted.key.participant).split("@")[0].split(":")[0]}`);
        }

        const full = String((args && args[0]) || "").toLowerCase() === "full";
        if (!full) {
            lines.push("", "_Pack name/author is not in the message, it is inside the file — use `.stickerinfo full` for that._");
            return B.send(sock, msg, sender, lines.join("\n"));
        }

        // full mode: real download + probe, failures reported honestly.
        try {
            const buf = await withTimeout(B.downloadQuoted(sock, msg), 25000, "sticker download");
            if (!Buffer.isBuffer(buf) || !buf.length) throw new Error("empty download");
            lines.push("", "🔎 *File check (downloaded)*");
            lines.push(`• Downloaded size: ${fmtBytes(buf.length)}`);
            try {
                const sharp = require("sharp");
                const meta = await sharp(buf).metadata();
                if (meta.format) lines.push(`• Actual format: ${meta.format}`);
                if (meta.width && meta.height) lines.push(`• Actual dimensions: ${meta.width} × ${meta.height} px`);
                if (meta.pages) lines.push(`• Frames/pages: ${meta.pages}${meta.pages > 1 ? " (animated)" : ""}`);
                lines.push(`• Transparency (alpha): ${meta.hasAlpha ? "yes" : "no"}`);
            } catch (e) {
                lines.push(`• Image probe failed: ${e.message}`);
            }
            // Sticker pack identity is a JSON blob in the WebP EXIF chunk.
            const raw = buf.toString("latin1");
            const nameM = raw.match(/"sticker-pack-name"\s*:\s*"([^"]{1,120})"/);
            const pubM = raw.match(/"sticker-pack-publisher"\s*:\s*"([^"]{1,120})"/);
            if (nameM) lines.push(`• Pack name: ${nameM[1]}`);
            if (pubM) lines.push(`• Pack publisher: ${pubM[1]}`);
            if (!nameM && !pubM) lines.push("• Pack name/publisher: not found in the file");
        } catch (e) {
            lines.push("", `⚠️ Full check could not be done: sticker download failed (${e.message}). The metadata above is still correct.`);
        }
        return B.send(sock, msg, sender, lines.join("\n"));
    });
