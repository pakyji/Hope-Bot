// autoread.js — .autoread on/off: per-chat toggle (key: autoRead).
// Enforcement: utils/autoFeatures.js reads getGroupSettings(chatJid).autoRead
// per incoming message (integrator hooks hookAutoFeatures in index.js).
const B = require("../utils/bigPack");

module.exports = B.safe("autoread", "Auto-read messages in this chat on/off", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "autoRead", "👀 Auto-read (this chat)");
});
