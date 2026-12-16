// .setgoodbye <text> — custom goodbye message for leaving members (admin only).
// Use {name} where the member's name/mention should appear.
// .setgoodbye on/off toggles goodbye, .setgoodbye reset restores the default text.
const B = require("../utils/bigPack");

const DEFAULT = "Goodbye {name} 👋";

module.exports = B.safe("setgoodbye", "Set goodbye message. Usage: .setgoodbye <text with {name}> | on/off/reset", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const input = (args || []).join(" ").trim();
    const low = input.toLowerCase();

    if (!input) {
        const cur = B.setting(sender, "goodbyeText", null) || DEFAULT;
        const on = !!B.setting(sender, "goodbye", false);
        return B.send(sock, msg, sender,
            `👋 *Goodbye message* (${on ? "ON ✅" : "OFF ❌"})\n${cur}\n\n` +
            "Usage: .setgoodbye <text>\nPut {name} where the leaving member's name should appear.\n" +
            "Example: .setgoodbye Goodbye {name}, see you again, friend! 👋\n" +
            ".setgoodbye on/off — goodbye on/off\n.setgoodbye reset — restore the default text");
    }
    if (low === "on" || low === "off") {
        B.setGroupSetting(sender, "goodbye", low === "on");
        return B.send(sock, msg, sender, `👋 Goodbye message turned ${low === "on" ? "ON ✅" : "OFF ❌"}.`);
    }
    if (low === "reset" || low === "clear") {
        B.setGroupSetting(sender, "goodbyeText", null);
        return B.send(sock, msg, sender, `👋 Goodbye text reset to the default:\n${DEFAULT}`);
    }
    const tpl = input.slice(0, 500);
    B.setGroupSetting(sender, "goodbyeText", tpl);
    // autoFeatures only sends goodbye when s.goodbye is on, so enable it here.
    B.setGroupSetting(sender, "goodbye", true);
    const preview = tpl.replace(/\{name\}/g, "@member");
    return B.send(sock, msg, sender,
        `✅ Goodbye message set (ON ✅):\n${tpl}\n\nPreview:\n${preview}` +
        (tpl.includes("{name}") ? "" : "\n\n⚠️ {name} was not included — the member's name will not appear in the message."));
});
