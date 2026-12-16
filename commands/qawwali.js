// .qawwali — send the qawwali joke voice note to the chat.
// Usage: .qawwali   (or "gay qawwali" via the natural trigger)
//
// The audio is a pre-made Opus file (female voice, qawwali style with a
// beat) bundled in assets/qawwali.ogg at deploy time. Sent as a
// WhatsApp voice note (ptt). NOTE (2026-12-06): the MP3 version was sent
// first and WhatsApp refused to play it ("something is wrong with the
// audio file") — ptt voice notes MUST be Opus in an OGG container, so
// always use the .ogg here, never the .mp3.

const fs = require("fs");
const path = require("path");

module.exports = {
    name: "qawwali",
    description: "Send the qawwali joke voice note. Usage: .qawwali",
    async execute(sock, msg, sender, args) {
        const audioPath = path.join(__dirname, "..", "assets", "qawwali.ogg");
        if (!fs.existsSync(audioPath)) {
            return await sock.sendMessage(sender, {
                text: "Qawwali audio not found. Ask the owner to deploy it again."
            }, { quoted: msg });
        }

        try {
            await sock.sendPresenceUpdate("recording", sender);
            await sock.sendMessage(sender, {
                audio: fs.readFileSync(audioPath),
                mimetype: "audio/ogg; codecs=opus",
                ptt: true,
            }, { quoted: msg });
            console.log("[qawwali] Sent voice note to", sender);
        } catch (error) {
            console.error("[qawwali] Error:", error);
            await sock.sendMessage(sender, {
                text: "Could not send the qawwali. Please try again in a little while."
            }, { quoted: msg });
        }
    }
};
