// deleted.js — .del / .deleted: show deleted messages stored.
// (.d is the Discord bridge command now.)
let downloadMediaMessage = null;
try { ({ downloadMediaMessage } = require("@whiskeysockets/baileys")); } catch (_e) {}
const { deletedStore, textOf, mediaOf } = require("../utils/antiDelete");
const { isSecretText } = require("../utils/secretGuard");
const { isClearSender } = require("../utils/clearChat");

module.exports = {
    name: "del",
    description: "Show deleted messages",
    async execute(sock, msg, sender, _args) {
        if (!(await isClearSender(sock, msg))) return;
        if (!deletedStore.length) {
            return await sock.sendMessage(sender, { text: "No deleted messages saved." }, { quoted: msg });
        }
        const last = deletedStore.filter(({ msg: m }) => !isSecretText(textOf(m.message))).slice(-10);
        let out = "🗑️ Deleted messages:\n";
        for (const { msg: m, at } of last) {
            const who = m.pushName || (m.key.participant || m.key.remoteJid || "").split("@")[0];
            const where = String(m.key.remoteJid || "").endsWith("@g.us") ? "group" : "private";
            out += `\n• ${new Date(at).toLocaleTimeString("en-GB")} (${where}) ${who}: ${textOf(m.message) || "[media]"}`;
        }
        await sock.sendMessage(sender, { text: out }, { quoted: msg });
        // Resend media of the most recent deleted message, if any.
        for (const recent of last.filter(({ msg: m }) => mediaOf(m.message))) {
          if (downloadMediaMessage) {
            try {
                const found = mediaOf(recent.msg.message);
                const buffer = await downloadMediaMessage(recent.msg, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
                if (buffer?.length && buffer.length <= 16 * 1024 * 1024) {
                    if (found.type === "imageMessage") await sock.sendMessage(sender, { image: buffer, caption: "🗑️ Deleted photo" });
                    else if (found.type === "videoMessage") await sock.sendMessage(sender, { video: buffer, caption: "🗑️ Deleted video", mimetype: found.media.mimetype || "video/mp4" });
                    else if (found.type === "audioMessage") await sock.sendMessage(sender, { audio: buffer, mimetype: found.media.mimetype || "audio/ogg; codecs=opus", ptt: !!found.media.ptt });
                    else if (found.type === "stickerMessage") await sock.sendMessage(sender, { sticker: buffer });
                }
            } catch (e) { console.error("[deleted] media failed:", e.message); }
          }
        }
    },
};
