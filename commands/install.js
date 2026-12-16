// .install <gist link> [filename] — owner only. Installs a Gist plugin
// after the pluginManager safety scan (allowlisted host, single .js,
// size cap, banned-capability scan, load check with rollback). Hot-loads.
const B = require("../utils/bigPack");
const PM = require("../utils/pluginManager");

module.exports = B.safe("install", "Install a Gist plugin (owner only). Usage: .install <gist link> [filename]", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const url = (args || [])[0];
    if (!url) {
        return B.send(sock, msg, sender,
            "Install a Gist plugin (owner only)\n\n" +
            "Usage: .install <gist link> [filename]\n" +
            "Example: .install https://gist.github.com/user/abc123 hello.js\n\n" +
            "The plugin file must be named after the command (hello.js = .hello), " +
            "use only require(\"../../utils/bigPack\"), and pass the safety scan. " +
            "See .plugins for installed plugins, .remove <name> to remove one.");
    }
    try {
        const r = await PM.installFromGist(url, (args || [])[1]);
        return B.send(sock, msg, sender,
            (r.updated ? "Plugin updated: ." : "Plugin installed: .") + r.name + "\n" +
            (r.description ? r.description + "\n" : "") +
            "It is live now, no restart needed. Try ." + r.name);
    } catch (e) {
        return B.send(sock, msg, sender, "Install failed: " + String(e && e.message).slice(0, 500));
    }
});
