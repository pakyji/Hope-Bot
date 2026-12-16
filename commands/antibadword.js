// .antibadword on/off — block swear / bad words (admin only).
// Setting key: antiBadword. Enforcement is in the integrator hook.
const B = require("../utils/bigPack");

module.exports = B.safe("antibadword", "Anti-badword on/off (admin). Usage: .antibadword on/off — when ON, messages with swear/bad words will be acted on", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "antiBadword", "🛡️ Anti-badword (swear words blocked)");
});
