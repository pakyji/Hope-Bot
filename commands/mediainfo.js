// mediainfo.js — inspect any quoted message: type, size, dimensions,
// duration, mimetype, caption, etc. — only fields actually present in the
// WhatsApp message metadata are reported, nothing is invented.
// Usage: reply to any message with .mediainfo
//        .mediainfo full  -> for image/sticker also downloads + probes the
//                            real file with sharp (format/dimensions/alpha).
// Video/audio/document are never downloaded (heavy); metadata only.
const B = require("../utils/bigPack");

function toNum(v) {
    if (v == null) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") { const n = Number(v); return Number.isFinite(n) ? n : null; }
    if (typeof v === "object" && "low" in v) { // protobuf Long
        return ((v.high || 0) >>> 0) * 4294967296 + (v.low >>> 0);
    }
    return null;
}
function fmtBytes(n) {
    if (n == null) return null;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB (${n} B)`;
    return `${(n / 1024 / 1024).toFixed(2)} MB (${n} B)`;
}
function fmtDuration(sec) {
    sec = Math.round(sec);
    const m = Math.floor(sec / 60), s = sec % 60;
    return m ? `${m}m ${s}s (${sec}s)` : `${s}s`;
}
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
        new Promise((_, reject) => setTimeout(() => reject(new Error(label + " timed out")), ms)),
    ]);
}
const MEDIA_KEYS = ["imageMessage", "videoMessage", "audioMessage", "documentMessage",
    "stickerMessage", "ptvMessage"];

module.exports = B.safe("mediainfo",
    "Info about a quoted message/media. Usage: reply to a message with .mediainfo (.mediainfo full for image/sticker)",
    async (sock, msg, sender, args) => {
        const quoted = B.quotedMessage(msg);
        if (!quoted) {
            return B.send(sock, msg, sender,
                "ℹ️ *Media Info*\n\n*Reply/quote* any message (photo, video, audio, document, sticker, text…) and type `.mediainfo`.\n" +
                "To also check the actual image/sticker file, use `.mediainfo full`.");
        }
        const { content, wrappers } = unwrap(quoted.message);
        const type = MEDIA_KEYS.find(k => content[k]) || Object.keys(content)[0] || "unknown";
        const m = content[type] || {};

        const lines = ["ℹ️ *Media Info*", ""];
        lines.push(`• Type: ${type}${wrappers.length ? ` (wrapped: ${wrappers.join(" → ")})` : ""}`);
        if (wrappers.some(w => w.startsWith("viewOnce"))) lines.push("• View once: yes 👁️");
        if (wrappers.includes("ephemeralMessage")) lines.push("• Disappearing/ephemeral: yes ⏳");
        if (quoted.key && quoted.key.participant) {
            lines.push(`• Sender: ${String(quoted.key.participant).split("@")[0].split(":")[0]}`);
        }

        if (MEDIA_KEYS.includes(type)) {
            if (m.mimetype) lines.push(`• MIME type: ${m.mimetype}`);
            const size = toNum(m.fileLength);
            if (size != null) lines.push(`• Size: ${fmtBytes(size)}`);
            const w = toNum(m.width), h = toNum(m.height);
            if (w != null && h != null) {
                lines.push(`• Dimensions: ${w} × ${h} px${h ? ` (ratio ${(w / h).toFixed(2)}:1)` : ""}`);
            }
            const secs = toNum(m.seconds);
            if (secs != null) lines.push(`• Duration: ${fmtDuration(secs)}`);
            if (type === "videoMessage" || type === "ptvMessage") {
                if (m.gifPlayback) lines.push("• GIF playback: yes");
                if (m.streamingSidecar) lines.push("• Streaming sidecar: present");
            }
            if (type === "audioMessage") lines.push(`• Voice note (PTT): ${m.ptt ? "yes 🎤" : "no (audio file)"}`);
            if (type === "stickerMessage") lines.push(`• Animated: ${m.isAnimated ? "yes 🎞️" : "no (static)"}`);
            if (type === "documentMessage") {
                if (m.fileName) lines.push(`• File name: ${String(m.fileName).slice(0, 120)}`);
                if (m.title) lines.push(`• Title: ${String(m.title).slice(0, 120)}`);
                const pages = toNum(m.pageCount);
                if (pages != null) lines.push(`• Pages: ${pages}`);
            }
            if (m.caption) lines.push(`• Caption: ${String(m.caption).slice(0, 200)}`);
            if (m.jpegThumbnail) {
                const t = Buffer.isBuffer(m.jpegThumbnail) ? m.jpegThumbnail.length
                    : (typeof m.jpegThumbnail === "string" ? m.jpegThumbnail.length : null);
                if (t) lines.push(`• Thumbnail: present (${fmtBytes(t)})`);
            }
            if (!m.mimetype && size == null && w == null && secs == null) {
                lines.push("• (This message's metadata has no size/dimensions)");
            }
        } else if (type === "conversation" || type === "extendedTextMessage") {
            const text = type === "conversation" ? String(content.conversation || "")
                : String(m.text || "");
            lines.push(`• Text length: ${text.length} characters, ${text.trim() ? text.trim().split(/\s+/).length : 0} words`);
            if (text) lines.push(`• Preview: ${text.slice(0, 200)}`);
            if (m.matchedText) lines.push(`• Link preview: ${String(m.matchedText).slice(0, 120)}`);
            if (m.title) lines.push(`• Link title: ${String(m.title).slice(0, 120)}`);
        } else if (type === "locationMessage" || type === "liveLocationMessage") {
            if (m.name) lines.push(`• Place: ${String(m.name).slice(0, 120)}`);
            if (m.address) lines.push(`• Address: ${String(m.address).slice(0, 160)}`);
            if (typeof m.degreesLatitude === "number" && typeof m.degreesLongitude === "number") {
                lines.push(`• Coordinates: ${m.degreesLatitude.toFixed(5)}, ${m.degreesLongitude.toFixed(5)}`);
            }
            if (type === "liveLocationMessage") lines.push("• Live location: yes 📍");
        } else if (type === "contactMessage" || type === "contactsArrayMessage") {
            if (m.displayName) lines.push(`• Contact name: ${String(m.displayName).slice(0, 120)}`);
            if (Array.isArray(m.contacts)) lines.push(`• Contacts: ${m.contacts.length}`);
            lines.push("• (vCard content is not shown for privacy)");
        } else if (type === "pollCreationMessage" || type === "pollCreationMessageV3") {
            if (m.name) lines.push(`• Poll: ${String(m.name).slice(0, 160)}`);
            if (Array.isArray(m.options)) lines.push(`• Options: ${m.options.length}`);
            if (m.selectableOptionsCount != null) lines.push(`• Selectable options: ${m.selectableOptionsCount}`);
        } else {
            const keys = Object.keys(m && typeof m === "object" ? m : {});
            lines.push(`• Fields: ${keys.length ? keys.slice(0, 15).join(", ") : "(no fields)"}`);
            lines.push("• (Detailed info is not available for this type; only type/fields are shown)");
        }

        const full = String((args && args[0]) || "").toLowerCase() === "full";
        if (full && (type === "imageMessage" || type === "stickerMessage")) {
            try {
                const buf = await withTimeout(B.downloadQuoted(sock, msg), 25000, "media download");
                if (!Buffer.isBuffer(buf) || !buf.length) throw new Error("empty download");
                lines.push("", "🔎 *File check (downloaded)*");
                lines.push(`• Downloaded size: ${fmtBytes(buf.length)}`);
                const sharp = require("sharp");
                const meta = await sharp(buf).metadata();
                if (meta.format) lines.push(`• Actual format: ${meta.format}`);
                if (meta.width && meta.height) lines.push(`• Actual dimensions: ${meta.width} × ${meta.height} px`);
                if (meta.pages) lines.push(`• Frames/pages: ${meta.pages}`);
                lines.push(`• Transparency (alpha): ${meta.hasAlpha ? "yes" : "no"}`);
                if (meta.space) lines.push(`• Colour space: ${meta.space}`);
            } catch (e) {
                lines.push("", `⚠️ Full check could not be completed: download/probe failed (${e.message}). The metadata above is still valid.`);
            }
        } else if (full) {
            lines.push("", "_`full` only downloads and checks the file for images/stickers; for this type only metadata is shown (video/audio/document are not downloaded — they are heavy)._");
        }
        return B.send(sock, msg, sender, lines.join("\n"));
    });
