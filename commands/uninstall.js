// .uninstall [name] — owner only. HONEST REFUSAL: no file deletion from
// chat (one typo/spoofed message could gut the bot, and the dispatcher Map
// would keep the deleted command alive in memory until restart anyway).
// Reports whether the named command file exists, then the real route.
const fs = require("node:fs");
const path = require("node:path");
const B = require("../utils/bigPack");

module.exports = B.safe("uninstall", "How to remove a command safely (owner only). Usage: .uninstall [name]", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const raw = String(args[0] || "").toLowerCase().replace(/^\./, "");
    const name = /^[a-z0-9_-]+$/.test(raw) ? raw : "";
    let exists = null;
    if (name) {
        try { exists = fs.existsSync(path.join(__dirname, `${name}.js`)); } catch (_e) { exists = null; }
    }

    return B.send(sock, msg, sender,
        "🗑️ *Uninstall — files won't be deleted from chat, friend*\n\n" +
        (name
            ? `Command *.${name}*: ${exists ? `commands/${name}.js exists.` : "no file with that name was found in commands/."}\n\n`
            : "Give a name, for example: .uninstall joke\n\n") +
        "I do *not* delete files from a chat message — one mistake or fake message could wipe out the whole bot. " +
        "And even deleting the file would leave the command alive in memory (the dispatcher) until a restart.\n\n" +
        "*The right way:*\n" +
        "1. Remove the file from commands/ on the host/deploy\n" +
        "2. Run .restart — that's when the command actually goes away\n" +
        "3. Confirm with .menu or by trying the command");
});
