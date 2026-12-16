// antitag.js — .antitag on/off: block tag-all / mass-tag spam in this group.
const B = require("../utils/bigPack");

module.exports = B.safe("antitag", "Anti-tag (mass tag block) on/off. Usage: .antitag on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "antiTag", "🏷️ Anti-tag");
});
