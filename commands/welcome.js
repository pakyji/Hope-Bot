// .welcome — Welcome message on/off + custom text (admins only, group only).
// Usage: .welcome | .welcome on/off | .welcome set <text> | .welcome reset | .welcome test
// Settings keys: welcome (bool, default ON), welcomeText (string|null).
// Placeholders in custom text: {user} / @user and {group}.
const B = require("../utils/bigPack");

const DEFAULT_TEXT = "👋 Welcome {user} to {group}! ⚔️\nPlease follow the group rules and enjoy 🔥";
const MAX_LEN = 1000;

module.exports = B.safe("welcome", "Turn the welcome message on/off or set custom text (admin). Usage: .welcome on/off/set <text>", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const sub = String((args && args[0]) || "").toLowerCase();
    const on = B.setting(sender, "welcome", true) !== false;
    const custom = B.setting(sender, "welcomeText", null);
    const current = (typeof custom === "string" && custom.trim()) ? custom : DEFAULT_TEXT;

    if (sub === "on" || sub === "off") {
        B.setGroupSetting(sender, "welcome", sub === "on");
        return B.send(sock, msg, sender, `👋 Welcome message turned ${sub === "on" ? "ON ✅" : "OFF ❌"}.`);
    }
    if (sub === "set") {
        const text = (args || []).slice(1).join(" ").trim();
        if (!text) {
            return B.send(sock, msg, sender, "Usage: .welcome set <text>\nPlaceholders: {user} or @user, and {group}\nExample: .welcome set Hello {user}, welcome to {group}! 🌹");
        }
        if (text.length > MAX_LEN) {
            return B.send(sock, msg, sender, `❌ Welcome text is too long (max ${MAX_LEN} characters). Shorten it and try again.`);
        }
        B.setGroupSetting(sender, "welcomeText", text);
        B.setGroupSetting(sender, "welcome", true);
        return B.send(sock, msg, sender, `✅ Welcome text set and welcome turned ON:\n\n${text}`);
    }
    if (sub === "reset" || sub === "default" || sub === "clear") {
        B.setGroupSetting(sender, "welcomeText", null);
        return B.send(sock, msg, sender, `♻️ Welcome text restored to the default:\n\n${DEFAULT_TEXT}`);
    }
    if (sub === "test" || sub === "preview") {
        const meta = await B.groupMeta(sock, sender);
        const preview = current
            .replace(/\{user\}|@user/g, `@${B.userKey(msg, sender)}`)
            .replace(/\{group\}/g, (meta && meta.subject) || "group");
        return sock.sendMessage(sender, { text: `👁️ Welcome preview (${on ? "ON ✅" : "OFF ❌"}):\n\n${preview}`, mentions: [B.participant(msg, sender)] }, { quoted: msg });
    }
    return B.send(sock, msg, sender,
        `👋 Welcome message: ${on ? "ON ✅" : "OFF ❌"}\n\nCurrent text:\n${current}\n\n` +
        "Commands:\n.welcome on/off\n.welcome set <text>  ({user}, {group} placeholders)\n.welcome reset\n.welcome test");
});
