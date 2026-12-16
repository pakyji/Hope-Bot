// autotyping.js — .autotyping on/off: per-chat toggle (key: autoTyping).
// Enforcement: utils/autoFeatures.js reads getGroupSettings(chatJid).autoTyping
// per incoming message (integrator hooks hookAutoFeatures in index.js).
const B = require("../utils/bigPack");

module.exports = B.safe("autotyping", "Auto typing presence in this chat on/off", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "autoTyping", "⌨️ Auto-typing (this chat)");
});
