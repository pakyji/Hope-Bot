// autojoin.js — .autojoin on/off: auto-join group from status invite link.
const { isAutoJoinOn, setAutoJoin } = require("../utils/autojoin");
const { isClearSender } = require("../utils/clearChat");

module.exports = {
    name: "autojoin",
    description: "Auto join group from status link",
    async execute(sock, msg, sender, args) {
        if (!(await isClearSender(sock, msg))) return;
        const arg = (args || []).join(" ").trim().toLowerCase();
        if (arg === "on" || arg === "off") {
            setAutoJoin(arg === "on");
            return await sock.sendMessage(sender, { text: `Auto join from group status: ${arg}` }, { quoted: msg });
        }
        await sock.sendMessage(sender, {
            text: `Auto join from group status: ${isAutoJoinOn() ? "on" : "off"}\n\n.autojoin on\n.autojoin off`,
        }, { quoted: msg });
    },
};
