// .vision — describe/answer about a quoted image.
// Honesty rule: only claim to see the image if the real vision API
// (same NVIDIA omni route as utils/ocrText.js, env AI_API_KEY_2)
// actually returns a description. Otherwise say plainly that vision
// is limited here and only use caption/metadata — never fake seeing it.
// Usage: reply to an image with .vision [optional question]
const B = require("../utils/bigPack");

function unwrap(message) {
    let m = message;
    for (let i = 0; i < 4 && m && typeof m === "object"; i++) {
        if (m.imageMessage) return { kind: "image", node: m.imageMessage };
        if (m.stickerMessage) return { kind: "sticker", node: m.stickerMessage };
        m = (m.ephemeralMessage && m.ephemeralMessage.message) ||
            (m.viewOnceMessage && m.viewOnceMessage.message) ||
            (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) ||
            (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message) ||
            null;
    }
    return null;
}

async function visionApi(buffer, mimetype, question) {
    const key = process.env.AI_API_KEY_2;
    if (!key || !buffer || !buffer.length) return null;
    const baseUrl = process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions";
    const model = process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
    const mime = /^image\/(jpeg|png|webp)$/.test(mimetype || "") ? mimetype : "image/jpeg";
    const prompt = question
        ? `Look at this image and answer in English only: ${question}\nDescribe only what is actually visible; if something is unclear, say so. Do not guess identities of people.`
        : "Describe this image in detail: main subject, people/objects, setting, colours, any visible text (transcribe it exactly), mood. Reply in English only, friendly. Only state what is actually visible; do not guess identities of people.";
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
                temperature: 0.3, max_tokens: 1024,
            }),
            signal: AbortSignal.timeout(60000),
        });
        if (!res.ok) { console.log("[vision] api HTTP", res.status); return null; }
        const data = await res.json();
        return String((data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "").trim() || null;
    } catch (e) {
        console.log("[vision] api failed:", e.message);
        return null;
    }
}

module.exports = B.safe("vision", "Describe a quoted image. Usage: reply to image with .vision [question]", async (sock, msg, sender, args) => {
    const question = args.join(" ").trim();
    const quoted = B.quotedMessage ? B.quotedMessage(msg) : null;
    const found = unwrap(quoted && quoted.message) || unwrap(msg.message);
    if (!found) {
        return B.send(sock, msg, sender, "🖼️ Reply to / quote an image and type `.vision`.\nExample: reply to an image + `.vision what is in this?`");
    }
    const node = found.node || {};
    const caption = String(node.caption || "").trim();
    let buffer = null;
    try { buffer = await B.downloadQuoted(sock, msg); } catch (_e) { buffer = null; }

    const seen = buffer ? await visionApi(buffer, node.mimetype, question) : null;
    if (seen) return B.send(sock, msg, sender, `🖼️ Vision:\n${seen}`);

    // No working vision API — be honest, use only real metadata/caption.
    const meta = [
        `type: ${found.kind}`,
        node.mimetype ? `format: ${node.mimetype}` : null,
        node.width && node.height ? `size: ${node.width}x${node.height}` : null,
        buffer && buffer.length ? `file: ${(buffer.length / 1024).toFixed(0)} KB (downloaded)` : "file: could not be downloaded",
        caption ? `caption: "${caption}"` : "caption: none",
    ].filter(Boolean).join("\n");
    const prompt =
        "A WhatsApp user quoted an image and asked: " + (question || "describe this image") + "\n" +
        "IMPORTANT: You CANNOT see the image. There is no working vision API in this bot right now. " +
        "Do NOT invent or guess what is in the picture. Start by honestly saying (in English only) " +
        "that AI vision is limited/unavailable here so you cannot actually see the image. " +
        "Then use ONLY this real metadata/caption to be as helpful as possible, and ask the user to describe the image or send its text if they want help with it:\n" + meta;
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, friendly WhatsApp assistant. Never fake seeing an image you cannot see. Be honest about limits, reply in English only.");
});
