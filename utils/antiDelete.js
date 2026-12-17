// antiDelete.js — deleted message reveal (user order 2026-12-15:
// "Message bhi koi delete kare to lekin gay phir bhi usse dekh sake").
// Caches incoming messages; on revoke, resends the original content.
// Toggle: .antidelete on/off (global, default ON).
let downloadMediaMessage = null;
try { ({ downloadMediaMessage } = require("@whiskeysockets/baileys")); } catch (e) {}
const { getGroupSettings, setGroupSetting } = require("./settings");
const { isSecretText } = require("./secretGuard");

const cache = new Map(); // id -> msg
const deletedStore = []; // {msg, at}
const hooked = new WeakSet();
const MAX = 1000;

function isAntiDeleteOn() { return getGroupSettings("__global").antiDelete !== false; }
function setAntiDelete(on) { setGroupSetting("__global", "antiDelete", !!on); }

function textOf(message) {
    if (!message) return "";
    return message.conversation || message.extendedTextMessage?.text ||
        message.imageMessage?.caption || message.videoMessage?.caption ||
        message.documentMessage?.caption || "";
}
function mediaOf(message) {
    for (const k of ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"]) {
        if (message?.[k]) return { type: k, media: message[k] };
    }
    const w = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2"].find(k => message?.[k]?.message);
    return w ? mediaOf(message[w].message) : null;
}

function hookAntiDelete(sock) {
    if (!sock || hooked.has(sock)) return;
    hooked.add(sock);
    sock.ev.on("messages.upsert", async ({ messages }) => {
        for (const m of messages || []) {
            try {
                if (!m?.message || !m.key?.id) continue;
                const proto = m.message.protocolMessage;
                if (proto && (proto.type === 0 || proto.type === "REVOKE")) {
                    if (!isAntiDeleteOn() || m.key.fromMe) continue;
                    const orig = cache.get(proto.key?.id);
                    if (!orig) continue;
                    if (isSecretText(textOf(orig.message))) { cache.delete(proto.key.id); console.log("[antidelete] secret message suppressed"); continue; }
                    cache.delete(proto.key.id);
                    deletedStore.push({ msg: orig, at: Date.now() });
                    if (deletedStore.length > 50) deletedStore.shift();
                    console.log("[antidelete] deleted, sending to Professor");
                    const to = orig.key.remoteJid;
                    const who = orig.pushName || (orig.key.participant || orig.key.remoteJid || "").split("@")[0];
                    const where = String(orig.key.remoteJid || "").endsWith("@g.us") ? "group" : "private";
                    const senderJid = orig.key.participant || orig.key.remoteJid;
                    const head = `🗑️ Deleted message (${where}) @${String(senderJid).split("@")[0]}:`;
                    const opts = { quoted: orig };
                    const mentions = [senderJid];
                    const txt = textOf(orig.message);
                    const found = mediaOf(orig.message);
                    let sent = false;
                    if (found && downloadMediaMessage) {
                        try {
                            const buffer = await downloadMediaMessage(orig, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
                            if (buffer?.length && buffer.length <= 16 * 1024 * 1024) {
                                if (found.type === "imageMessage") { await sock.sendMessage(to, { image: buffer, caption: head + (txt ? " " + txt : ""), mentions }, opts); sent = true; }
                                else if (found.type === "videoMessage") { await sock.sendMessage(to, { video: buffer, caption: head + (txt ? " " + txt : ""), mimetype: found.media.mimetype || "video/mp4", mentions }, opts); sent = true; }
                                else if (found.type === "audioMessage") { await sock.sendMessage(to, { text: head, mentions }, opts); await sock.sendMessage(to, { audio: buffer, mimetype: found.media.mimetype || "audio/ogg; codecs=opus", ptt: !!found.media.ptt }); sent = true; }
                                else if (found.type === "stickerMessage") { await sock.sendMessage(to, { text: head, mentions }, opts); await sock.sendMessage(to, { sticker: buffer }); sent = true; }
                                else if (found.type === "documentMessage") { await sock.sendMessage(to, { document: buffer, fileName: found.media.fileName || "file", caption: head, mentions }, opts); sent = true; }
                            }
                        } catch (e) { console.error("[antidelete] media send failed:", e.message); }
                    }
                    if (!sent) await sock.sendMessage(to, { text: head + " " + (txt || "[media]"), mentions }, opts);
                    continue;
                }
                if (m.key.fromMe) continue;
                if (isSecretText(textOf(m.message))) continue;
                cache.set(m.key.id, m);
                if (cache.size > MAX) cache.delete(cache.keys().next().value);
            } catch (e) { console.error("[antidelete] failed:", e.message); }
        }
    });
}

module.exports = { hookAntiDelete, isAntiDeleteOn, setAntiDelete, deletedStore, textOf, mediaOf };
