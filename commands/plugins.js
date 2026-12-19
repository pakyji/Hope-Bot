// .plugins — owner only. Lists Gist-installed plugins (see .install).
const fs = require("node:fs");
const B = require("../utils/bigPack");
const PM = require("../utils/pluginManager");

module.exports = B.safe("plugins", "List installed Gist plugins (owner only). Usage: .plugins", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const installed = PM.listPlugins();
    let builtin = 0;
    try { builtin = fs.readdirSync(__dirname).filter((f) => f.endsWith(".js")).length; } catch (_e) {}
    if (!installed.length) {
        return B.send(sock, msg, sender,
            "No Gist plugins installed yet.\n" +
            "Install one: .install <gist link>\n" +
            "Built-in commands: " + builtin + " (see .help)");
    }
    const lines = installed.map((p, i) =>
        (i + 1) + ". ." + p.name + (p.description ? ` — ${p.description}` : "") +
        "\n    " + (p.source || ""));
    return B.send(sock, msg, sender,
        "Installed Gist plugins (" + installed.length + ")\n\n" + lines.join("\n") +
        "\n\nRemove one: .remove <name>\nBuilt-in commands: " + builtin + " (see .help)");
});
