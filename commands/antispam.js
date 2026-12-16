// .antispam on/off — block repeated/spam messages (admin only).
// Setting key: antiSpam. Enforcement is in the integrator hook.
const B = require("../utils/bigPack");

module.exports = B.safe("antispam", "Anti-spam on/off (admin). Usage: .antispam on/off — when ON, repeated/spam messages will be acted on", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "antiSpam", "🛡️ Anti-spam (spam messages blocked)");
});
