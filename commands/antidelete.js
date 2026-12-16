// antidelete.js — .antidelete on/off: deleted message reveal.
const { isAntiDeleteOn, setAntiDelete } = require("../utils/antiDelete");
const { isClearSender } = require("../utils/clearChat");

module.exports = {
    name: "antidelete",
    description: "Deleted message reveal on/off",
    async execute(sock, msg, sender, args) {
        if (!(await isClearSender(sock, msg))) return;
        const arg = (args || []).join(" ").trim().toLowerCase();
        if (arg === "on" || arg === "off") {
            setAntiDelete(arg === "on");
            return await sock.sendMessage(sender, { text: `Anti-delete: ${arg}` }, { quoted: msg });
        }
        await sock.sendMessage(sender, {
            text: `Anti-delete: ${isAntiDeleteOn() ? "on" : "off"}\n\n.antidelete on\n.antidelete off`,
        }, { quoted: msg });
    },
};
