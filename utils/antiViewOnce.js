// utils/antiViewOnce.js — AUTOMATIC anti view-once (user order
// 2026-12-13: "Gay mein antiviewonce add karo").
// View-once photo/video/voice in an allow-listed group is downloaded
// and resent as a normal message so it can be seen/saved again.
// Toggle: "gay antiviewonce on/off" (settings antiViewOnce, default ON).
let downloadMediaMessage = null;
try { ({ downloadMediaMessage } = require("@whiskeysockets/baileys")); } catch (_e) {}
const { getGroupSettings } = require("./settings");

const MAX_BYTES = 16 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30000;
const seen = new Set();

function extractViewOnce(message) {
    let content = message, sawViewOnce = false;
    for (let d = 0; d < 5 && content && typeof content === "object"; d++) {
        for (const k of ["imageMessage", "videoMessage", "audioMessage"]) {
            if (content[k]) {
                if (sawViewOnce || content[k].viewOnce) return { type: k, media: content[k] };
                return null;
            }
        }
        let next = null;
        for (const w of ["viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension", "ephemeralMessage", "documentWithCaptionMessage"]) {
            if (content[w]?.message) {
                if (w.startsWith("viewOnce")) sawViewOnce = true;
                next = content[w].message; break;
            }
        }
        if (!next) return null;
        content = next;
    }
    return null;
}

// HARD OFF (owner order 2026-12-27: "View once bhi off kar do").
// Group + DM: view-once media is never resent. .vv command separate.
const ANTI_VIEW_ONCE_HARD_OFF = true;
async function tryAntiViewOnce(sock, msg, sender, isGroup, isAllowedGroup, loadAutoReplyConfig) {
    if (ANTI_VIEW_ONCE_HARD_OFF) return false;
    try {
        if (!msg?.message || msg.key?.fromMe) return false; // group + private chat (user order 2026-12-13)
        const found = extractViewOnce(msg.message);
        const _k=Object.keys(msg.message); if (_k.some(k=>/image|video|audio|viewOnce/i.test(k))) console.log(`[antiviewonce] check keys=${_k.join(",")} group=${isGroup} found=${found ? found.type : "no"}`);
        if (!found) {
            // Temporary diagnostic (2026-12-13): tell DM sender what arrived.
            if (!isGroup) {
                const mk = Object.keys(msg.message).find(k => /image|video|audio/i.test(k));
                if (mk) {
                    const _media = msg.message[mk] || {};
                }
            }
            return false;
        }
        if (isGroup) {
            if (getGroupSettings(sender).antiViewOnce === false) return false;
            const cfg = loadAutoReplyConfig ? loadAutoReplyConfig() : null;
            if (isAllowedGroup && !(await isAllowedGroup(sock, sender, cfg))) return false;
        }
        const id = msg.key.id;
        if (id && seen.has(id)) return true;
        if (id) { seen.add(id); if (seen.size > 500) seen.delete(seen.values().next().value); }
        // Levanter antivv method: forward the message with the
        // viewOnce flag stripped (no re-download needed).
        try {
            const copy = structuredClone(msg);
            let c = copy.message;
            for (let d = 0; d < 5 && c; d++) {
                if (c[found.type]) { delete c[found.type].viewOnce; break; }
                const w = ["viewOnceMessage","viewOnceMessageV2","viewOnceMessageV2Extension","ephemeralMessage","documentWithCaptionMessage"].find(k => c[k]?.message);
                if (!w) break;
                if (w.startsWith("viewOnce")) { copy.message = c[w].message; c = copy.message; }
                else c = c[w].message;
            }
            await sock.sendMessage(sender, { forward: copy, force: true }, { quoted: msg });
            console.log(`[antiviewonce] forwarded ${found.type} in ${sender}`);
            return true;
        } catch (e) {
            console.error("[antiviewonce] forward failed, trying download:", e.message);
        }
        if (!downloadMediaMessage) return false;
        const buffer = await Promise.race([
            downloadMediaMessage(msg, "buffer", {}, { logger: undefined, reuploadRequest: sock.updateMediaMessage }),
            new Promise((_, rej) => setTimeout(() => rej(new Error("download timeout")), DOWNLOAD_TIMEOUT_MS)),
        ]);
        if (!buffer || !buffer.length || buffer.length > MAX_BYTES) return false;
        const cap = found.media.caption ? `\n${found.media.caption}` : "";
        const caption = `👁️ View once opened${cap}`;
        if (found.type === "imageMessage") {
            await sock.sendMessage(sender, { image: buffer, caption }, { quoted: msg });
        } else if (found.type === "videoMessage") {
            await sock.sendMessage(sender, { video: buffer, caption, mimetype: found.media.mimetype || "video/mp4" }, { quoted: msg });
        } else {
            await sock.sendMessage(sender, { audio: buffer, mimetype: found.media.mimetype || "audio/ogg; codecs=opus", ptt: !!found.media.ptt }, { quoted: msg });
        }
        console.log(`[antiviewonce] resent ${found.type} in ${sender} (${buffer.length} bytes)`);
        return true;
    } catch (e) {
        console.error("[antiviewonce] failed:", e.message);
        return false;
    }
}

module.exports = { tryAntiViewOnce, extractViewOnce };
