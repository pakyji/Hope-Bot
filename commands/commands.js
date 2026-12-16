// .commands — Full grouped list of every command file, with total count.
// Usage: .commands           -> full list (chunked if long)
//        .commands <word>    -> only commands/categories matching <word>
// Rendering lives in help.js (_sendList) so .help and .commands never drift.
const B = require("../utils/bigPack");
const help = require("./help");

module.exports = B.safe(
    "commands",
    "List all commands grouped with count. Usage: .commands [search-word]",
    async (sock, msg, sender, args) => {
        const filter = String((args && args[0]) || "").toLowerCase().replace(/^\.+/, "");
        return help._sendList(sock, msg, sender, filter);
    }
);
