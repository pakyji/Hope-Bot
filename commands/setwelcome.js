// .setwelcome <text> — custom welcome message for new members (admin only).
// Use {name} where the new member's name/mention should appear.
// .setwelcome on/off toggles welcome, .setwelcome reset restores the default text.
const B = require("../utils/bigPack");

const DEFAULT = "Hello {name}, welcome to the group! ⚔️";

module.exports = B.safe("setwelcome", "Set welcome message. Usage: .setwelcome <text with {name}> | on/off/reset", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const input = (args || []).join(" ").trim();
    const low = input.toLowerCase();

    if (!input) {
        const cur = B.setting(sender, "welcomeText", null) || DEFAULT;
        const on = B.setting(sender, "welcome", true) !== false;
        return B.send(sock, msg, sender,
            `👋 *Welcome message* (${on ? "ON ✅" : "OFF ❌"})\n${cur}\n\n` +
            "Usage: .setwelcome <text>\nPut {name} where the new member's name should appear.\n" +
            "Example: .setwelcome Hello {name}, welcome to Syndicate! ⚔️\n" +
            ".setwelcome on/off — welcome on/off\n.setwelcome reset — restore the default text");
    }
    if (low === "on" || low === "off") {
        B.setGroupSetting(sender, "welcome", low === "on");
        return B.send(sock, msg, sender, `👋 Welcome message turned ${low === "on" ? "ON ✅" : "OFF ❌"}.`);
    }
    if (low === "reset" || low === "clear") {
        B.setGroupSetting(sender, "welcomeText", null);
        return B.send(sock, msg, sender, `👋 Welcome text reset to the default:\n${DEFAULT}`);
    }
    const tpl = input.slice(0, 500);
    B.setGroupSetting(sender, "welcomeText", tpl);
    B.setGroupSetting(sender, "welcome", true);
    const preview = tpl.replace(/\{name\}/g, "@newmember");
    return B.send(sock, msg, sender,
        `✅ Welcome message set (ON ✅):\n${tpl}\n\nPreview:\n${preview}` +
        (tpl.includes("{name}") ? "" : "\n\n⚠️ {name} was not included — the new member's name will not appear in the message."));
});
