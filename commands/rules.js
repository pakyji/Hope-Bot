// .rules — Show this group's rules (set by admin via .setrules).
// Usage: .rules   (group only)
const B = require("../utils/bigPack");

module.exports = B.safe("rules", "Show group rules. Usage: .rules", async (sock, msg, sender, _args) => {
    if (!String(sender).endsWith("@g.us")) return B.send(sock, msg, sender, "This command only works in a group.");
    const rules = B.setting(sender, "rules", null);
    if (rules) {
        const meta = await B.groupMeta(sock, sender);
        const title = meta && meta.subject ? ` — ${meta.subject}` : "";
        return B.send(sock, msg, sender, `📜 *Group Rules${title}*\n\n${rules}`);
    }
    const meta = await B.groupMeta(sock, sender);
    if (meta && meta.desc) {
        return B.send(sock, msg, sender,
            "📜 The admin has not set separate rules yet (.setrules).\n\n" +
            `📌 *Group description:*\n${meta.desc}`);
    }
    return B.send(sock, msg, sender, "📜 This group's rules have not been set yet. An admin can set them with .setrules <rules>.");
});
