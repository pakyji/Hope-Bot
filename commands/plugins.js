// .plugins — compact list of installed command files.
const fs = require("fs");
const B = require("../utils/bigPack");

module.exports = B.safe("plugins", "Installed commands (compact). Usage: .plugins", async (sock, msg, sender) => {
    const names = fs.readdirSync(__dirname)
        .filter((f) => f.endsWith(".js"))
        .map((f) => f.slice(0, -3))
        .sort();
    const header = "🧩 *Plugins* — {n} commands installed".replace("{n}", names.length) + "\n\n";
    const items = names.map((n, i) => "." + n);
    // Chunk under B.send's 6000-char cap so a big pack never truncates.
    let chunk = header;
    for (const item of items) {
        const piece = (chunk === header || chunk.endsWith("\n\n") ? "" : ", ") + item;
        if (chunk.length + piece.length > 5000) { await B.send(sock, msg, sender, chunk); chunk = item; }
        else chunk += piece;
    }
    await B.send(sock, msg, sender, chunk);
});
