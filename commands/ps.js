// ps.js — .ps <text>: send directly to PS group (owner only, no confirmation).
const { isOwner, sendToPs } = require("../utils/psBridge");
module.exports = {
    name: "ps",
    description: "Send message to PS group",
    async execute(sock, msg, sender, args) {
        if (!(await isOwner(sock, msg))) return;
        const text = (args || []).join(" ").trim();
        if (!text) {
            return await sock.sendMessage(sender, { text: "Usage: .ps <message>" }, { quoted: msg });
        }
        if (text.length > 500) {
            return await sock.sendMessage(sender, { text: "That message is too long — the PS limit is 500 characters. Please shorten it." }, { quoted: msg });
        }
        try {
            await sendToPs(text);
            await sock.sendMessage(sender, { text: "Sent ✅ psaccount will post it in the PS group shortly." }, { quoted: msg });
        } catch (e) {
            await sock.sendMessage(sender, { text: "The bridge failed: " + e.message + "\nPlease try .ps again." }, { quoted: msg });
        }
    },
};
