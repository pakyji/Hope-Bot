// .antiflood on/off — block too many messages at once (flood) (admin only).
// Setting key: antiFlood. Enforcement is in the integrator hook.
const B = require("../utils/bigPack");

module.exports = B.safe("antiflood", "Anti-flood on/off (admin). Usage: .antiflood on/off — when ON, sending too many messages in a short time will be acted on", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "antiFlood", "🛡️ Anti-flood (message flooding blocked)");
});
