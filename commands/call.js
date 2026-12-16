// call.js — .call <number> : bot calls that number and plays greeting.
const { placeCall } = require("../utils/voiceCall");

module.exports = {
    name: "call",
    description: "Make a WhatsApp voice call from the bot: .call 15550101234",
    async execute(sock, msg, sender, args) {
        const B = require("../utils/bigPack");
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const raw = (args || []).join("").replace(/[^0-9]/g, "");
        if (!raw || raw.length < 9 || raw.length > 15) {
            await sock.sendMessage(sender, { text: "Please provide a number: .call 15550101234" }, { quoted: msg });
            return;
        }
        try {
            await placeCall(`${raw}@s.whatsapp.net`);
            await sock.sendMessage(sender, { text: `Calling ${raw}... they will hear the greeting when they answer.` }, { quoted: msg });
        } catch (e) {
            await sock.sendMessage(sender, { text: `The call did not go through: ${e.message}` }, { quoted: msg });
        }
    },
};
