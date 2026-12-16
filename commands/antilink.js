// .antilink on/off — block links in the group (admin only).
// Setting key: antiLink (existing). Enforcement is in the integrator hook.
const B = require("../utils/bigPack");

module.exports = B.safe("antilink", "Anti-link on/off (admin). Usage: .antilink on/off — when ON, links sent in the group will be acted on", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "antiLink", "🛡️ Anti-link (links blocked)");
});
