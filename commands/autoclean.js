// .autoclean on/off — auto-clean toggle for this group (admin only).
const B = require("../utils/bigPack");

module.exports = B.safe("autoclean", "Auto-clean on/off. Usage: .autoclean on/off", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "autoclean", "🧹 Auto-clean");
});
