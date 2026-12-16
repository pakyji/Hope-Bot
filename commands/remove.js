// .remove <name> — owner only. Removes an installed Gist plugin.
// Built-in commands are protected and can never be removed from chat.
const B = require("../utils/bigPack");
const PM = require("../utils/pluginManager");

module.exports = B.safe("remove", "Remove an installed Gist plugin (owner only). Usage: .remove <name>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    if (!(args || [])[0]) return B.send(sock, msg, sender, "Usage: .remove <plugin name>\nSee .plugins for the list.");
    try {
        const r = PM.removePlugin(args[0]);
        return B.send(sock, msg, sender, "Plugin removed: ." + r.name + "\nIt is off now, no restart needed.");
    } catch (e) {
        return B.send(sock, msg, sender, "Remove failed: " + String(e && e.message).slice(0, 400));
    }
});
