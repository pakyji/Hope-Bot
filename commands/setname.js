// .setname — Change the group subject/name. Admins only; bot must be admin too.
// Usage: .setname <new group name>
const B = require("../utils/bigPack");

module.exports = B.safe(
    "setname",
    "Change group name. Usage: .setname <new name> (admins only)",
    async (sock, msg, sender, args) => {
        if (!(await B.requireAdmin(sock, msg, sender))) return;
        const name = args.join(" ").trim();
        if (!name) return B.send(sock, msg, sender, "Usage: .setname <new group name>");
        if (name.length > 100) {
            return B.send(sock, msg, sender, "❌ Name is too long (max 100 characters).");
        }
        try {
            await sock.groupUpdateSubject(sender, name);
        } catch (_e) {
            return B.send(
                sock, msg, sender,
                "❌ Could not change the group name. Check that the Hope Bot is a group admin and that changing the name is allowed in the group settings."
            );
        }
        return B.send(sock, msg, sender, `✅ Group name updated:\n📌 *${name}*`);
    }
);
