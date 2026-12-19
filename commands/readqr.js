// readqr.js — .readqr: reply to a QR image/sticker (or .readqr <image-url>)
// to decode it via api.qrserver.com read-qr-code endpoint.
// Honest limits: blurry/small/damaged QRs and some fancy designs fail;
// the API result (or its error) is reported as-is, never invented.
const B = require("../utils/bigPack");

function quotedContent(msg) {
    const q = B.quotedMessage(msg);
    if (!q) return null;
    let m = q.message;
    for (let d = 0; d < 4 && m && typeof m === "object"; d++) {
        if (m.imageMessage || m.stickerMessage ||
            (m.documentMessage && /^image\//.test(m.documentMessage.mimetype || ""))) return m;
        const inner = (m.ephemeralMessage && m.ephemeralMessage.message) ||
            (m.viewOnceMessage && m.viewOnceMessage.message) ||
            (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) ||
            (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message);
        if (!inner) return m;
        m = inner;
    }
    return m;
}

function parseResult(json) {
    // Shape: [{ type:"qrcode", symbol:[{ seq:0, data:"..."|null, error:null|"..." }] }]
    const out = [];
    for (const item of Array.isArray(json) ? json : []) {
        for (const sym of (item && item.symbol) || []) {
            if (sym && sym.data) out.push(String(sym.data));
        }
    }
    return out;
}

module.exports = B.safe("readqr",
    "Read a QR code. Reply to a QR image: .readqr  (or .readqr <image-url>)",
    async (sock, msg, sender, args) => {
        const urlArg = (args[0] || "").trim();
        let json = null;
        try {
            if (/^https?:\/\//i.test(urlArg)) {
                const res = await fetch(
                    "https://api.qrserver.com/v1/read-qr-code/?fileurl=" +
                    encodeURIComponent(urlArg),
                    { signal: AbortSignal.timeout(30000), headers: { "User-Agent": "GAY-Bot/1.0" } });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                json = await res.json();
            } else {
                const content = quotedContent(msg);
                if (!content || (!content.imageMessage && !content.stickerMessage && !content.documentMessage)) {
                    return B.send(sock, msg, sender,
                        "📷 Reply to a QR image and write .readqr,\nor send .readqr <image-link>, friend.");
                }
                let buf = await B.downloadQuoted(sock, msg);
                if (!buf || !buf.length) throw new Error("download empty");
                // qrserver reads PNG/JPG reliably; WebP stickers -> PNG first.
                if (content.stickerMessage || buf.toString("ascii", 8, 12) === "WEBP") {
                    try {
                        const sharp = require("sharp");
                        buf = await sharp(buf).png().toBuffer();
                    } catch (_e) { /* try original bytes anyway */ }
                }
                const form = new FormData();
                form.append("file", new Blob([buf], { type: "image/png" }), "qr.png");
                const res = await fetch("https://api.qrserver.com/v1/read-qr-code/", {
                    method: "POST", body: form, signal: AbortSignal.timeout(30000),
                    headers: { "User-Agent": "GAY-Bot/1.0" },
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                json = await res.json();
            }
        } catch (e) {
            console.error("[readqr] failed:", e.message);
            return B.send(sock, msg, sender,
                "❌ Could not read the QR code, friend — the service seems to be down, or the image did not download. Please try again.");
        }
        const found = parseResult(json);
        if (!found.length) {
            return B.send(sock, msg, sender,
                "❌ No QR code was found in this image, friend. Send a clear, larger image and try again.");
        }
        await B.send(sock, msg, sender,
            `📷 Here is what is inside the QR code:\n\n${found.join("\n\n").slice(0, 3500)}`);
    });
