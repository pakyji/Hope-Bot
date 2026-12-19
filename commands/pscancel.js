// pscancel.js — legacy: confirmation removed, nothing to cancel.
const { isOwner, clearPending } = require("../utils/psBridge");
module.exports = {
    name: "pscancel",
    description: "Legacy — nothing to cancel",
    async execute(sock, msg, sender, _args) {
        if (!(await isOwner(sock, msg))) return;
        clearPending();
        await sock.sendMessage(sender, { text: "Nothing to cancel — .ps sends directly now." }, { quoted: msg });
    },
};
