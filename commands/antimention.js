// antimention.js — .antimention on/off: block mention spam in this group.
const B = require("../utils/bigPack");

module.exports = B.safe("antimention", "Anti-mention on/off. Usage: .antimention on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "antiMention", "🔕 Anti-mention");
});
