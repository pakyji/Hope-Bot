// .setmain — owner only, inside a group. Makes THIS group the main
// group: bridge relay messages (Telegram/Discord/PS) and bot
// logs/notifications land here instead of the old group. Normal bot
// behaviour everywhere else stays the same.
// .setmain status — show current setting. .setmain off — back to env fallback.
const B = require("../utils/bigPack");
const { getMainGroupJid, setMainGroupJid, clearMainGroup, isMainGroupSet } = require("../utils/mainGroup");

module.exports = B.safe("setmain", "Make this group the main group for bridge relays and logs (owner only). Usage: .setmain | .setmain status | .setmain off", async (sock, msg, sender, args) => {
    console.log("[setmain] attempt in " + (String(sender).endsWith("@g.us") ? "group" : "private chat"));
    if (!(await B.requireOwner(sock, msg, sender))) { console.log("[setmain] owner check failed"); return; }
    const arg = (args || []).join(" ").trim().toLowerCase();
    if (arg === "status") {
        const cur = getMainGroupJid();
        const where = !cur ? "not set (no env fallback either)"
            : isMainGroupSet() ? "set with .setmain"
            : "env fallback group";
        const here = sender === cur ? "\nThis group IS the main group." : "";
        return B.send(sock, msg, sender, "🏠 Main group: " + where + "." + here + "\nBridge relays and bot logs go to the main group.");
    }
    if (arg === "off") {
        clearMainGroup();
        return B.send(sock, msg, sender, "🏠 Main group cleared. Bridge relays and bot logs are back to the env fallback group.");
    }
    if (!String(sender).endsWith("@g.us")) {
        return B.send(sock, msg, sender, "Open the group you want as main and type .setmain inside it.");
    }
    setMainGroupJid(sender);
    await B.send(sock, msg, sender, "🏠 This is now the main group.\nBridge relay messages (Telegram, Discord, PS) and bot logs will come here.\nNormal bot commands and replies keep working in every group as before.");
});
