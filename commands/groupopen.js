// .groupopen — Open the group so every member can send messages (admins only).
// Usage: .groupopen
const B = require("../utils/bigPack");

module.exports = B.safe("groupopen", "Open the group so all members can send messages (admin). Usage: .groupopen", async (sock, msg, sender, _args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const meta = await B.groupMeta(sock, sender);
    if (meta && meta.announce === false) {
        return B.send(sock, msg, sender, "🔓 The group is already open — all members can send messages.");
    }
    try {
        await sock.groupSettingUpdate(sender, "not_announcement");
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ The group could not be opened. Check that I (the bot) am an admin in the group, then try again.");
    }
    return B.send(sock, msg, sender, "🔓 Group opened — now all members can send messages.");
});
