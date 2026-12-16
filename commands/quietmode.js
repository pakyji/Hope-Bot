// .quietmode on/off — quiet mode toggle for this group (admin only).
const B = require("../utils/bigPack");

module.exports = B.safe("quietmode", "Quiet mode on/off. Usage: .quietmode on/off", async (sock, msg, sender, args) => {
    return B.toggleCmd(sock, msg, sender, args, "quietmode", "🤫 Quiet mode");
});
