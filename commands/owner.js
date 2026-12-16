// .owner — bot owner contact info (generic/public only, no private details).
const B = require("../utils/bigPack");

module.exports = B.safe("owner", "Bot owner info", async (sock, msg, sender) => {
    return B.send(sock, msg, sender,
        "👑 *Hope Bot — Owner*\n" +
        "━━━━━━━━━━━━\n" +
        "👤 Owner: *Professor*\n" +
        "🏴 Community: Hope Community\n" +
        "🤖 Bot: Hope Bot — Hope Community's own assistant\n\n" +
        "📩 Contact: Reach Professor in this group/community — " +
        "mention him in the group or ask an admin.\n" +
        "💡 If you have a suggestion or a problem with the bot, mention it in the group and it will reach Professor.\n\n" +
        "━━━━━━━━━━━━\n" +
        "     𝓑𝔂 𝓟𝓻𝓸𝓯𝓮𝓼𝓼𝓸𝓻");
});
