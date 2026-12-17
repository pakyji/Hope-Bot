// .keys — owner only, private chat only. Synced key health:
// per-provider counts by status + last check time, hashes only.
const { isOwner } = require("../utils/psBridge");
const keySync = require("../utils/keySync");
const ICON = { working: "✅", "rate-limited": "⏳", dead: "💀", unchecked: "❔" };
module.exports = {
    name: "keys",
    description: "Owner only (private): synced API key health",
    async execute(sock, msg, sender) {
        if (!(await isOwner(sock, msg))) return;
        if (String(sender).endsWith("@g.us")) {
            return sock.sendMessage(sender, { text: "Use .keys in private chat only." });
        }
        try {
            const health = await keySync.listHealth();
            const lines = Object.entries(health).map(([p, h]) => {
                const parts = ["working", "rate-limited", "dead", "unchecked"]
                    .filter((s) => h[s]).map((s) => `${ICON[s]}${h[s]} ${s}`).join(" · ");
                const checked = h.lastChecked
                    ? " · checked " + new Date(h.lastChecked).toLocaleString("en-GB",
                        { timeZone: process.env.TIMEZONE || "UTC", day: "2-digit", month: "short",
                          hour: "2-digit", minute: "2-digit" })
                    : "";
                return `${p}: ${h.total} (${h.hashes.map((x, i) => `${i + 1}=#${x}`).join(", ")})\n   ${parts}${checked}`;
            });
            const envDead = keySync.envDeadCount();
            if (envDead) lines.push(`Env keys blocked as dead: ${envDead}`);
            await sock.sendMessage(sender, { text: lines.length
                ? "🔑 Synced keys (all bots):\n" + lines.join("\n")
                : "🔑 No synced keys yet. Add one with .addkey <provider> <key>" });
        } catch (e) {
            await sock.sendMessage(sender, { text: "❌ Could not read keys: " + e.message });
        }
    },
};
