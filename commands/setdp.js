// .setdp — Change the group's display picture (DP).
// Usage: send an image with caption ".setdp", or reply to an image with ".setdp",
//        or: .setdp <image URL>
// Only works in groups. Bot must be a group admin.
// Owner permission: only the owner can change it directly. A non-owner's
// request is stored (image saved, or URL) and the owner is asked —
// owner approves with .approve.

const { addRequest, isOwner, ownerJid } = require("../pending");

let downloadMediaMessage = null;
try {
    ({ downloadMediaMessage } = require("@whiskeysockets/baileys"));
} catch (_e) {
    // Baileys not resolvable (e.g. local check without node_modules).
    // URL mode still works; image-download mode will say so.
    downloadMediaMessage = null;
}

function getImageMessage(message) {
    if (!message) return null;
    // Direct image in this message (handles ephemeral wrapper too)
    let inner = message.message || message;
    if (inner.ephemeralMessage) inner = inner.ephemeralMessage.message || inner;
    if (inner.imageMessage) return { key: message.key, message: inner };
    // Quoted image
    const quoted = inner.extendedTextMessage?.contextInfo?.quotedMessage;
    if (quoted) {
        let q = quoted;
        if (q.ephemeralMessage) q = q.ephemeralMessage.message || q;
        if (q.imageMessage) {
            return {
                key: {
                    remoteJid: message.key.remoteJid,
                    id: inner.extendedTextMessage.contextInfo.stanzaId,
                    participant: inner.extendedTextMessage.contextInfo.participant,
                    fromMe: false,
                },
                message: q,
            };
        }
    }
    return null;
}

module.exports = {
    name: "setdp",
    description: "Change the group DP. Usage: send image with .setdp, reply to an image with .setdp, or .setdp <image URL>",
    async execute(sock, msg, sender, args) {
        if (!sender.endsWith("@g.us")) {
            return await sock.sendMessage(sender, {
                text: "This command only works in a group."
            }, { quoted: msg });
        }

        const url = (args.join(" ").trim() || "").match(/^https?:\/\/\S+$/i)?.[0];

        // Non-owner: ask the owner, store the request, do not execute.
        if (!isOwner(msg, sender)) {
            const fs = require("node:fs");
            const path = require("node:path");
            let value = null;
            if (url) {
                value = url;
            } else {
                const imageMsg = getImageMessage(msg);
                if (!imageMsg || !downloadMediaMessage) {
                    return await sock.sendMessage(sender, {
                        text: "Usage: send an image with .setdp as the caption, reply to an image with .setdp, or use .setdp <image URL>"
                    }, { quoted: msg });
                }
                const buffer = await downloadMediaMessage(imageMsg, "buffer", {});
                if (!buffer || !buffer.length) {
                    return await sock.sendMessage(sender, {
                        text: "Could not download the image. Try again."
                    }, { quoted: msg });
                }
                const dir = path.join(__dirname, "..", "data");
                fs.mkdirSync(dir, { recursive: true });
                const filePath = path.join(dir, `pending-dp-${Date.now().toString(36)}.bin`);
                fs.writeFileSync(filePath, buffer);
                value = `file:${filePath}`;
            }
            const req = addRequest("setdp", value, sender, msg.pushName || "", msg.key?.participant || "");
            const oj = ownerJid();
            const mention = oj ? [oj] : [];
            const ownerTag = oj ? `@${oj.split("@")[0]} ` : "";
            await sock.sendMessage(sender, {
                text: `${ownerTag}Owner approval needed — ${msg.pushName || "someone"} wants to change the group DP.\nOwner, please approve with: .approve (or .approve ${req.id})`,
                mentions: mention,
            }, { quoted: msg });
            return;
        }

        try {
            if (url) {
                await sock.updateProfilePicture(sender, { url });
                return await sock.sendMessage(sender, {
                    text: "✅ Group DP updated."
                }, { quoted: msg });
            }

            const imageMsg = getImageMessage(msg);
            if (!imageMsg) {
                return await sock.sendMessage(sender, {
                    text: "Usage: send an image with .setdp as the caption, reply to an image with .setdp, or use .setdp <image URL>"
                }, { quoted: msg });
            }

            if (!downloadMediaMessage) {
                return await sock.sendMessage(sender, {
                    text: "Image download is not available right now — use .setdp <image URL>."
                }, { quoted: msg });
            }

            const buffer = await downloadMediaMessage(imageMsg, "buffer", {});
            if (!buffer || !buffer.length) {
                return await sock.sendMessage(sender, {
                    text: "Could not download the image. Try again."
                }, { quoted: msg });
            }

            await sock.updateProfilePicture(sender, buffer);
            await sock.sendMessage(sender, {
                text: "✅ Group DP updated."
            }, { quoted: msg });
        } catch (error) {
            console.error("[setdp] Error:", error);
            await sock.sendMessage(sender, {
                text: "Could not change the DP — make me a group admin, then try again."
            }, { quoted: msg });
        }
    }
};
