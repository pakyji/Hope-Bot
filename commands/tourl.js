// tourl.js — .tourl: reply to any media to upload it and get a public URL.
// Tries tmpfiles.org first (temporary link), then catbox.moe. Both are
// free anonymous hosts — the link is PUBLIC, anyone with it can open the
// file. If both hosts refuse/down, it says so honestly (no fake link).
const B = require("../utils/bigPack");

const MAX_INPUT = 64 * 1024 * 1024;

function quotedMedia(msg) {
    const q = B.quotedMessage(msg);
    if (!q) return null;
    let m = q.message;
    for (let d = 0; d < 4 && m && typeof m === "object"; d++) {
        for (const k of ["imageMessage", "videoMessage", "stickerMessage",
            "audioMessage", "documentMessage"]) {
            if (m[k]) return { kind: k, media: m[k] };
        }
        const inner = (m.ephemeralMessage && m.ephemeralMessage.message) ||
            (m.viewOnceMessage && m.viewOnceMessage.message) ||
            (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) ||
            (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message);
        if (!inner) return null;
        m = inner;
    }
    return null;
}

function extFor(kind, media) {
    const name = media.fileName || "";
    const m = name.match(/\.([A-Za-z0-9]{1,8})$/);
    if (m) return m[1].toLowerCase();
    const mime = (media.mimetype || "").split(";")[0];
    const map = {
        "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
        "image/gif": "gif", "video/mp4": "mp4", "audio/ogg": "ogg",
        "audio/mpeg": "mp3", "audio/mp4": "m4a", "application/pdf": "pdf",
    };
    if (map[mime]) return map[mime];
    if (kind === "stickerMessage") return "webp";
    if (kind === "imageMessage") return "jpg";
    if (kind === "videoMessage") return "mp4";
    if (kind === "audioMessage") return "ogg";
    return "bin";
}

async function uploadTmpfiles(buf, filename, mime) {
    const form = new FormData();
    form.append("file", new Blob([buf], { type: mime }), filename);
    const res = await fetch("https://tmpfiles.org/api/v1/upload", {
        method: "POST", body: form, signal: AbortSignal.timeout(60000),
        headers: { "User-Agent": "GAY-Bot/1.0" },
    });
    if (!res.ok) throw new Error("tmpfiles HTTP " + res.status);
    const j = await res.json();
    const url = j && j.data && j.data.url;
    if (!url) throw new Error("tmpfiles: no url in response");
    // tmpfiles page URL -> direct download URL
    return url.replace("tmpfiles.org/", "tmpfiles.org/dl/");
}

async function uploadCatbox(buf, filename, mime) {
    const form = new FormData();
    form.append("reqtype", "fileupload");
    form.append("fileToUpload", new Blob([buf], { type: mime }), filename);
    const res = await fetch("https://catbox.moe/user/api.php", {
        method: "POST", body: form, signal: AbortSignal.timeout(60000),
        headers: { "User-Agent": "GAY-Bot/1.0" },
    });
    if (!res.ok) throw new Error("catbox HTTP " + res.status);
    const text = (await res.text()).trim();
    if (!/^https?:\/\//.test(text)) throw new Error("catbox: " + text.slice(0, 120));
    return text;
}

module.exports = B.safe("tourl",
    "Upload replied media and get a public URL. Reply to media: .tourl",
    async (sock, msg, sender) => {
        const found = quotedMedia(msg);
        if (!found) {
            return B.send(sock, msg, sender,
                "🔗 Reply to an image/video/sticker/file and type .tourl, friend.");
        }
        const buf = await B.downloadQuoted(sock, msg);
        if (!buf || !buf.length) throw new Error("download empty");
        if (buf.length > MAX_INPUT) {
            return B.send(sock, msg, sender, "❌ That file is too big, friend (uploads over 64MB aren't allowed).");
        }
        const mime = (found.media.mimetype || "application/octet-stream").split(";")[0];
        const filename = "gay-" + Date.now() + "." + extFor(found.kind, found.media);

        const errors = [];
        for (const [host, fn, note] of [
            ["tmpfiles.org", uploadTmpfiles, "temporary link, it will expire after a while"],
            ["catbox.moe", uploadCatbox, "hosted on catbox, usually lasts a long time"],
        ]) {
            try {
                const url = await fn(buf, filename, mime);
                return B.send(sock, msg, sender,
                    `🔗 ${url}\n📦 Host: ${host} (${note})\n⚠️ This is a public link — anyone who has it can open the file.`);
            } catch (e) {
                errors.push(host + ": " + e.message);
                console.error("[tourl]", host, "failed:", e.message);
            }
        }
        await B.send(sock, msg, sender,
            "❌ Upload failed, friend — both free hosts refused or are down:\n" +
            errors.join("\n") + "\nTry again in a little while.");
    });
