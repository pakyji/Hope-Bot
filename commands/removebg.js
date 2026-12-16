// removebg.js — background removal, HONEST version.
// There is no reliable free keyless background-removal API, and this bot has
// no local ML model for it — so this command never fakes a cutout.
// Real paths only:
//  1. If REMOVE_BG_API_KEY (or REMOVEBG_API_KEY) is set in the environment,
//     the quoted image is sent to the official remove.bg API and the real
//     transparent PNG is returned. Key is read from env only, never stored
//     or echoed.
//  2. Otherwise it explains the limitation and offers a real alternative:
//     `.removebg sticker` converts the quoted image into a WhatsApp sticker
//     (background NOT removed — said clearly in the reply).
// Usage: reply to an image with .removebg  /  .removebg sticker
const B = require("../utils/bigPack");

function unwrap(message) {
    let content = message;
    for (let depth = 0; depth < 5 && content && typeof content === "object"; depth++) {
        const wrapKey = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2",
            "viewOnceMessageV2Extension", "documentWithCaptionMessage"]
            .find(k => content[k] && content[k].message);
        if (!wrapKey) break;
        content = content[wrapKey].message;
    }
    return content || {};
}
function quotedImageType(msg) {
    const quoted = B.quotedMessage(msg);
    if (!quoted) return null;
    const content = unwrap(quoted.message);
    if (content.imageMessage) return "imageMessage";
    if (content.stickerMessage) return "stickerMessage";
    if (content.documentMessage && typeof content.documentMessage.mimetype === "string"
        && content.documentMessage.mimetype.startsWith("image/")) return "documentMessage";
    return Object.keys(content)[0] || "unknown";
}
function withTimeout(promise, ms, label) {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(label + " timed out")), ms)),
    ]);
}

const LIMITATION =
    "🖼️ *Remove Background — the honest truth*\n\n" +
    "Friend, removing a background needs an AI model or a paid API (like remove.bg). " +
    "There is no reliable free keyless API, and the bot currently has no API key or local model — " +
    "so I will not send you a fake \"background removed\" photo. ❌\n\n" +
    "What I *can actually* do:\n" +
    "• Reply to a photo with `.removebg sticker` — the photo will become a WhatsApp sticker (the background stays exactly as it is; only the format becomes a sticker)\n" +
    "• `.sticker <prompt>` — a new AI image in sticker style\n\n" +
    "_If Professor adds a remove.bg API key to the bot (env: REMOVE_BG_API_KEY), this same `.removebg` will start returning a real transparent PNG._";

module.exports = B.safe("removebg",
    "Remove an image background (real removal with an API key, otherwise an honest limitation + sticker option). Usage: reply to a photo with .removebg",
    async (sock, msg, sender, args) => {
        const wantSticker = ["sticker", "yes", "haan"].includes(String((args && args[0]) || "").toLowerCase());
        const type = quotedImageType(msg);

        if (!type) {
            return B.send(sock, msg, sender,
                LIMITATION + "\n\n👉 First *reply to/quote a photo*, then write `.removebg` or `.removebg sticker`.");
        }
        if (!["imageMessage", "stickerMessage", "documentMessage"].includes(type)) {
            return B.send(sock, msg, sender,
                `ℹ️ This quoted message is not a photo — it is *${type}*. Only a photo/image background can be removed, friend.\n\n` + LIMITATION);
        }

        const apiKey = process.env.REMOVE_BG_API_KEY || process.env.REMOVEBG_API_KEY || "";
        if (apiKey && !wantSticker) {
            // Real remove.bg call — only ever with a configured key.
            try {
                await sock.sendPresenceUpdate("composing", sender).catch(() => {});
                const img = await withTimeout(B.downloadQuoted(sock, msg), 25000, "image download");
                if (!Buffer.isBuffer(img) || !img.length) throw new Error("image download empty");
                const form = new FormData();
                form.append("image_file", new Blob([img]), "image.jpg");
                form.append("size", "auto");
                const res = await fetch("https://api.remove.bg/v1.0/removebg", {
                    method: "POST",
                    headers: { "X-Api-Key": apiKey },
                    body: form,
                    signal: AbortSignal.timeout(60000),
                });
                if (!res.ok) {
                    const detail = (await res.text().catch(() => "")).slice(0, 200);
                    throw new Error(`remove.bg HTTP ${res.status}${detail ? ": " + detail : ""}`);
                }
                const out = Buffer.from(await res.arrayBuffer());
                if (!out.length) throw new Error("remove.bg returned empty image");
                await sock.sendMessage(sender, {
                    document: out,
                    mimetype: "image/png",
                    fileName: "no-background.png",
                    caption: "✅ Background removed (remove.bg) — sent as a transparent PNG document so the transparency is preserved.",
                }, { quoted: msg });
                return;
            } catch (e) {
                return B.send(sock, msg, sender,
                    `❌ Could not remove the background: ${e.message}\n\n` +
                    "To turn the photo into a sticker, reply to that photo and write `.removebg sticker` (the background will not be removed in that).");
            }
        }

        if (wantSticker) {
            try {
                await sock.sendPresenceUpdate("composing", sender).catch(() => {});
                const img = await withTimeout(B.downloadQuoted(sock, msg), 25000, "image download");
                if (!Buffer.isBuffer(img) || !img.length) throw new Error("image download empty");
                const { imageToSticker } = require("../utils/sticker");
                const sticker = await imageToSticker(img);
                if (!sticker) throw new Error("sticker conversion failed (the image may be too small)");
                await sock.sendMessage(sender, { sticker }, { quoted: msg });
                return B.send(sock, msg, sender,
                    "🏷️ Sticker created, friend — please note, the *background was not removed* in this; the photo was only converted to sticker format.");
            } catch (e) {
                return B.send(sock, msg, sender,
                    `❌ Could not create the sticker either: ${e.message}\nSend the photo again, reply to it, and try again, friend.`);
            }
        }

        // No API key, no sticker request: honest explanation + offer.
        return B.send(sock, msg, sender, LIMITATION);
    });
