// autoaireply.js — .autoaireply on/off (admin): AI reply to ordinary
// (non-command) messages in this chat, stored per chat as
// settings[sender].autoAiReply (default OFF — spam/AI-cost risk).
// Distinct from .autoreply, which only gates the existing addressed-only
// behaviour (ping/"gay"/reply-to-bot in ../autoReply.js).
// INTEGRATOR HOOK (required for enforcement): in utils/autoFeatures.js
// (or maybeAutoReply), if `s.autoAiReply`, text is non-empty, not a "."
// command, not fromMe, and the message was NOT already answered by
// keyword/autorespond/autotranslate/addressed auto-reply, send ONE
// quoted B.ai(text) reply with a per-chat cooldown (e.g. >=10s) so the
// bot never floods or double-replies.
const B = require("../utils/bigPack");

module.exports = B.safe("autoaireply", "AI auto-reply to messages on/off (admin). Usage: .autoaireply on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "autoAiReply", "🧠 Auto AI-reply", true);
});
