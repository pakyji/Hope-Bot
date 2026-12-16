// .antibot on/off — block other bots / bot-like messages (admin only).
// Setting key: antiBot. Enforcement is in the integrator hook.
const B = require("../utils/bigPack");

module.exports = B.safe("antibot", "Anti-bot on/off (admin). Usage: .antibot on/off — when ON, messages from other bots will be acted on", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "antiBot", "🛡️ Anti-bot (other bots blocked)");
});
