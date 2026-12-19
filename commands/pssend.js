// pssend.js — legacy: confirmation removed, .ps sends directly now.
const { isOwner } = require("../utils/psBridge");
module.exports = {
    name: "pssend",
    description: "Legacy — .ps sends directly now",
    async execute(sock, msg, sender, _args) {
        if (!(await isOwner(sock, msg))) return;
        await sock.sendMessage(sender, { text: "No confirmation needed anymore — just write .ps <message> and it sends directly." }, { quoted: msg });
    },
};
