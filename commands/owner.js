// .owner — bot owner contact info (generic/public only, no private details).
const B = require("../utils/bigPack");

module.exports = B.safe("owner", "Bot owner info", async (sock, msg, sender) => {
    return B.send(sock, msg, sender,
        "👑 *Hope Bot — Owner*\n" +
        "━━━━━━━━━━━━\n" +
        "👤 Owner: *owner*\n" +
        "🏴 Community: the community\n" +
        "🤖 Bot: Hope Bot — the community's own assistant\n\n" +
        "📩 Contact: Reach owner in this group/community — " +
        "mention him in the group or ask an admin.\n" +
        "💡 If you have a suggestion or a problem with the bot, mention it in the group and it will reach the owner.\n\n" +
        "━━━━━━━━━━━━\n" +
        "     𝓑𝔂 𝓟𝓻𝓸𝓯𝓮𝓼𝓼𝓸𝓻");
});
