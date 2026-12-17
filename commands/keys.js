// .keys — owner only, private chat only. Counts + short hashes only.
const { isOwner } = require("../utils/psBridge");
const keySync = require("../utils/keySync");
module.exports = {
    name: "keys",
    description: "Owner only (private): synced API key counts",
    async execute(sock, msg, sender) {
        if (!(await isOwner(sock, msg))) return;
        if (String(sender).endsWith("@g.us")) {
            return sock.sendMessage(sender, { text: "Use .keys in private chat only." });
        }
        try {
            const counts = await keySync.listCounts();
            const lines = Object.entries(counts).map(([p, hashes]) =>
                `${p}: ${hashes.length} (${hashes.map((h, i) => `${i + 1}=#${h}`).join(", ")})`);
            await sock.sendMessage(sender, { text: lines.length
                ? "🔑 Synced keys (all bots):\n" + lines.join("\n")
                : "🔑 No synced keys yet. Add one with .addkey <provider> <key>" });
        } catch (e) {
            await sock.sendMessage(sender, { text: "❌ Could not read keys: " + e.message });
        }
    },
};
