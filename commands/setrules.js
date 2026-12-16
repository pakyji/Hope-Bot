// .setrules — Admin sets/clears this group's rules (stored via group settings, key "rules").
// Usage: .setrules <rules text>   |   .setrules clear
const B = require("../utils/bigPack");

module.exports = B.safe("setrules", "Set group rules (admin). Usage: .setrules <text> | .setrules clear", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const text = (args || []).join(" ").trim();
    if (!text) {
        const cur = B.setting(sender, "rules", null);
        return B.send(sock, msg, sender,
            "📜 Usage: .setrules <rules text>\nTo remove the rules: .setrules clear\n\n" +
            (cur ? `Current rules:\n${cur}` : "No rules are set yet."));
    }
    if (/^(clear|delete|remove|off)$/i.test(text)) {
        B.setGroupSetting(sender, "rules", null);
        return B.send(sock, msg, sender, "🗑️ Group rules removed.");
    }
    if (text.length > 2000) return B.send(sock, msg, sender, `❌ Rules are too long (${text.length}/2000 characters). Please shorten them.`);
    B.setGroupSetting(sender, "rules", text);
    // Verify the write actually landed before claiming success.
    if (B.setting(sender, "rules", null) !== text) {
        return B.send(sock, msg, sender, "❌ Could not save the rules, please try again.");
    }
    return B.send(sock, msg, sender, `✅ Rules set. Members can view them with .rules.\n\n📜 *Rules*\n${text}`);
});
