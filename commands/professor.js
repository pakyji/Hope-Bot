// professor.js — .professor <text>: Owner only, Professor
// posts it in the PS Syndicate group. (.ps also offers 1/2 choice.)
const { isOwner, sendToPs } = require("../utils/psBridge");
let senderOverride = null; // test hook only
const cmd = {
    name: "professor",
    description: "Send message to PS group as Professor: .professor <message>",
    async execute(sock, msg, sender, args) {
        if (!(await isOwner(sock, msg))) return;
        const text = (args || []).join(" ").trim();
        if (!text) {
            return await sock.sendMessage(sender, { text: "Usage: .professor <message>" }, { quoted: msg });
        }
        if (text.length > 500) {
            return await sock.sendMessage(sender, { text: "That message is too long — the PS limit is 500 characters. Please shorten it." }, { quoted: msg });
        }
        try {
            let result = null;
            if (senderOverride) result = await senderOverride(text, "professor");
            else result = await sendToPs(text, "professor");
            await sock.sendMessage(sender, { text: result && result.sent === false ? "Queued 📤 Professor" : "Sent ✅ Professor" }, { quoted: msg });
        } catch (e) {
            await sock.sendMessage(sender, { text: "The bridge failed: " + e.message + "\nPlease try .professor again." }, { quoted: msg });
        }
    },
};
cmd._setSender = (fn) => { senderOverride = fn || null; };
module.exports = cmd;
