// autorespond.js — .autorespond on/off (admin): instant NON-AI canned
// responses in this chat (e.g. greeting -> fixed reply), stored
// per chat as settings[sender].autoRespond (default OFF).
// Distinct from .autoaireply (AI-generated) and .autoreply (existing
// addressed-only AI gate).
// INTEGRATOR HOOK (required for enforcement): in utils/autoFeatures.js
// message handler, before keyword/AI paths, if `s.autoRespond` and text
// matches a canned pattern (greetings etc.) and is not a "." command /
// not fromMe, send the fixed quoted reply once and mark replied=true
// so no second automation answers the same message.
const B = require("../utils/bigPack");

module.exports = B.safe("autorespond", "Auto-respond (canned replies, no AI) on/off (admin). Usage: .autorespond on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "autoRespond", "💬 Auto-respond", true);
});
