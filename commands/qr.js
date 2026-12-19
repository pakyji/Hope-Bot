// qr.js — .qr <text|url>: generate a QR code image via api.qrserver.com.
const B = require("../utils/bigPack");

module.exports = B.safe("qr",
    "Make a QR code. Usage: .qr <text or link>",
    async (sock, msg, sender, args) => {
        const text = args.join(" ").trim();
        if (!text) {
            return B.send(sock, msg, sender,
                "📷 Usage: .qr <text or link>\nExample: .qr https://example.com");
        }
        if (text.length > 1000) {
            return B.send(sock, msg, sender,
                "❌ That text is too long, friend — keep the QR text to 1000 characters or fewer.");
        }
        const url = "https://api.qrserver.com/v1/create-qr-code/?size=512x512&margin=12&data=" +
            encodeURIComponent(text);
        let img;
        try {
            const res = await fetch(url, {
                signal: AbortSignal.timeout(20000),
                headers: { "User-Agent": "GAY-Bot/1.0" },
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            img = Buffer.from(await res.arrayBuffer());
            if (img.length < 500) throw new Error("QR image too small");
        } catch (e) {
            console.error("[qr] failed:", e.message);
            return B.send(sock, msg, sender,
                "❌ Could not create the QR code, friend — the service seems to be down. Please try again in a little while.");
        }
        await sock.sendMessage(sender, {
            image: img,
            caption: `📷 Your QR code is ready:\n${text.slice(0, 200)}`,
        }, { quoted: msg });
    });
