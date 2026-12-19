// .groupclose — Close the group so only admins can send messages (admins only).
// Usage: .groupclose
const B = require("../utils/bigPack");

module.exports = B.safe("groupclose", "Close the group so only admins can send messages (admin). Usage: .groupclose", async (sock, msg, sender, _args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const meta = await B.groupMeta(sock, sender);
    if (meta && meta.announce === true) {
        return B.send(sock, msg, sender, "🔒 The group is already closed — only admins can send messages.");
    }
    try {
        await sock.groupSettingUpdate(sender, "announcement");
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ The group could not be closed. Check that I (the bot) am an admin in the group, then try again.");
    }
    return B.send(sock, msg, sender, "🔒 Group closed — now only admins can send messages. To reopen: .groupopen");
});
