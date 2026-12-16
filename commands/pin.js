// pin.js — pin a message on WhatsApp and every bridge.
//   .pin <message>            Professor only: the message is sent and
//                             pinned on WhatsApp, Telegram .t/.t2/.t3
//                             and Discord .d; PS gets the message with
//                             an honest note (PS has no pin feature).
//                             Optional trailing duration: .pin <message> 7d
//   .pin (reply/quoted)       Old behaviour: pin the quoted WhatsApp
//                             message (group admin). If Professor does
//                             it and the quoted message has text, that
//                             text is also sent + pinned on the bridges.
//   .pin 24h|7d|30d (quoted)  Same, with a WhatsApp pin duration.
const B = require("../utils/bigPack");
const bridgeMedia = require("../utils/bridgeMedia");

const DURATIONS = { "24h": 86400, "1d": 86400, "7d": 604800, "30d": 2592000 };

function quotedKey(sock, msg, sender) {
    const ctx = B.quotedCtx(msg);
    if (!ctx || !ctx.stanzaId) return null;
    const me = sock && sock.user && (sock.user.id || sock.user.lid);
    const fromMe = !!(ctx.participant && me && B.digits(ctx.participant) === B.digits(me));
    const key = {
        remoteJid: (msg.key && msg.key.remoteJid) || sender,
        id: ctx.stanzaId,
        fromMe,
    };
    if (ctx.participant) key.participant = ctx.participant;
    return key;
}

function quotedText(msg) {
    const q = B.quotedMessage(msg);
    const m = (q && q.message) || {};
    const text =
        m.conversation ||
        (m.extendedTextMessage && m.extendedTextMessage.text) ||
        (m.imageMessage && m.imageMessage.caption) ||
        (m.videoMessage && m.videoMessage.caption) ||
        (m.documentMessage && m.documentMessage.caption) ||
        "";
    return String(text || "").trim();
}

// Pin one WhatsApp message key. Returns an English result line.
async function pinOnWhatsApp(sock, sender, key, label) {
    try {
        // Baileys: type 1 = PIN_FOR_ALL
        await sock.sendMessage(sender, { pin: key, type: 1, time: DURATIONS[label] || DURATIONS["7d"] });
        return "📱 WhatsApp: ✅ pinned here (for " + label + ")";
    } catch (e) {
        return "📱 WhatsApp: ❌ pin failed here — maybe 3 messages are already pinned (WhatsApp's limit), or the bot is not a group admin";
    }
}

module.exports = B.safe("pin", "Pin a message everywhere (Professor): .pin <message> — WhatsApp + Telegram + Discord pinned, PS noted. Reply .pin [24h|7d|30d] pins the quoted message", async (sock, msg, sender, args) => {
    const words = (args || []).slice();
    let label = "7d";
    // Trailing duration token, e.g. ".pin hello everyone 7d".
    if (words.length > 1 && DURATIONS[String(words[words.length - 1]).toLowerCase()]) {
        label = String(words.pop()).toLowerCase();
    } else if (words.length === 1 && DURATIONS[String(words[0]).toLowerCase()]) {
        label = String(words[0]).toLowerCase();
        words.length = 0;
    }
    const text = words.join(" ").trim().slice(0, 900);
    const key = quotedKey(sock, msg, sender);

    // Message mode: .pin <message> — Professor only, all bridges.
    if (text) {
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const lines = ["📌 Pinning everywhere..."];
        try {
            const sent = await sock.sendMessage(sender, { text: "📌 " + text });
            const sentKey = sent && sent.key;
            if (sentKey && sentKey.id) {
                lines.push(await pinOnWhatsApp(sock, sender, {
                    remoteJid: sentKey.remoteJid || sender,
                    id: sentKey.id,
                    fromMe: true,
                }, label));
            } else {
                lines.push("📱 WhatsApp: ❌ message sent, but WhatsApp returned no message id to pin");
            }
        } catch (e) {
            lines.push("📱 WhatsApp: ❌ could not send the message here");
        }
        const results = await bridgeMedia.pinTextToBridges(text);
        lines.push(bridgeMedia.formatResults(results));
        return B.send(sock, msg, sender, lines.join("\n"));
    }

    // Quoted mode: old WhatsApp pin (+ bridges for Professor).
    if (!key) {
        return B.send(sock, msg, sender,
            "📌 Usage:\n" +
            ".pin <message> — Professor only: send + pin on WhatsApp, Telegram and Discord (PS has no pin)\n" +
            "Reply to a message with .pin — pin that message here (group admin). Duration: .pin 24h / .pin 7d / .pin 30d");
    }
    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
    const lines = [await pinOnWhatsApp(sock, sender, key, label)];

    const owner = await B.isOwner(sock, msg).catch(() => false);
    if (owner) {
        const qText = quotedText(msg);
        if (qText) {
            const results = await bridgeMedia.pinTextToBridges(qText.slice(0, 900));
            lines.push(bridgeMedia.formatResults(results));
        } else {
            lines.push("Bridges: the quoted message has no text, so nothing was sent to the bridges (only text can be pinned there).");
        }
    }
    return B.send(sock, msg, sender, lines.join("\n"));
});
