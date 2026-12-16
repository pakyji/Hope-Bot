// autorecording.js — .autorecording on/off: per-chat toggle (key: autoRecording).
// Enforcement: utils/autoFeatures.js reads getGroupSettings(chatJid).autoRecording
// per incoming message (integrator hooks hookAutoFeatures in index.js).
const B = require("../utils/bigPack");

module.exports = B.safe("autorecording", "Auto recording presence in this chat on/off", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "autoRecording", "🎙️ Auto-recording (this chat)");
});
