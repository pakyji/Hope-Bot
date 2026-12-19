// .setdesc — Show or change the group description. Admins only to change;
// bot must be admin too. Usage: .setdesc [new description | clear]
const B = require("../utils/bigPack");

module.exports = B.safe(
    "setdesc",
    "Show/change group description. Usage: .setdesc [new description|clear] (admins only to change)",
    async (sock, msg, sender, args) => {
        if (!String(sender).endsWith("@g.us")) {
            return B.send(sock, msg, sender, "This command only works in a group.");
        }
        const desc = args.join(" ").trim();
        if (!desc) {
            const meta = await B.groupMeta(sock, sender);
            const current = meta && meta.desc ? meta.desc : "No description set.";
            return B.send(sock, msg, sender, `📝 *Current description:*\n${current}\n\nChange: .setdesc <new description>\nRemove: .setdesc clear`);
        }
        if (!(await B.requireAdmin(sock, msg, sender))) return;
        const clearing = desc.toLowerCase() === "clear";
        if (!clearing && desc.length > 512) {
            return B.send(sock, msg, sender, "❌ Description is too long (max 512 characters).");
        }
        try {
            await sock.groupUpdateDescription(sender, clearing ? "" : desc);
        } catch (_e) {
            return B.send(
                sock, msg, sender,
                "❌ Could not change the description. Check that the Hope Bot is a group admin and that changing the description is allowed in the group settings."
            );
        }
        return B.send(
            sock, msg, sender,
            clearing ? "✅ Group description removed." : `✅ Group description updated:\n📝 ${desc}`
        );
    }
);
