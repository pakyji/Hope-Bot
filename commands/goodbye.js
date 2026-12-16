// .goodbye — Goodbye message on/off + custom text (admins only, group only).
// Usage: .goodbye | .goodbye on/off | .goodbye set <text> | .goodbye reset | .goodbye test
// Settings keys: goodbye (bool, default ON), goodbyeText (string|null).
// Placeholders in custom text: {user} / @user and {group}.
const B = require("../utils/bigPack");

const DEFAULT_TEXT = "👋 {user} has left the group. Goodbye, friend — the door is always open 🌹";
const MAX_LEN = 1000;

module.exports = B.safe("goodbye", "Turn the goodbye message on/off or set custom text (admin). Usage: .goodbye on/off/set <text>", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const sub = String((args && args[0]) || "").toLowerCase();
    const on = B.setting(sender, "goodbye", true) !== false;
    const custom = B.setting(sender, "goodbyeText", null);
    const current = (typeof custom === "string" && custom.trim()) ? custom : DEFAULT_TEXT;

    if (sub === "on" || sub === "off") {
        B.setGroupSetting(sender, "goodbye", sub === "on");
        return B.send(sock, msg, sender, `👋 Goodbye message turned ${sub === "on" ? "ON ✅" : "OFF ❌"}.`);
    }
    if (sub === "set") {
        const text = (args || []).slice(1).join(" ").trim();
        if (!text) {
            return B.send(sock, msg, sender, "Usage: .goodbye set <text>\nPlaceholders: {user} or @user, and {group}\nExample: .goodbye set Goodbye {user}, {group} will miss you 🌹");
        }
        if (text.length > MAX_LEN) {
            return B.send(sock, msg, sender, `❌ The goodbye text is too long (max ${MAX_LEN} characters). Shorten it and try again.`);
        }
        B.setGroupSetting(sender, "goodbyeText", text);
        B.setGroupSetting(sender, "goodbye", true);
        return B.send(sock, msg, sender, `✅ Goodbye text set and goodbye turned ON:\n\n${text}`);
    }
    if (sub === "reset" || sub === "default" || sub === "clear") {
        B.setGroupSetting(sender, "goodbyeText", null);
        return B.send(sock, msg, sender, `♻️ Goodbye text reset to the default:\n\n${DEFAULT_TEXT}`);
    }
    if (sub === "test" || sub === "preview") {
        const meta = await B.groupMeta(sock, sender);
        const preview = current
            .replace(/\{user\}|@user/g, "@" + B.userKey(msg, sender))
            .replace(/\{group\}/g, (meta && meta.subject) || "group");
        return sock.sendMessage(sender, { text: `👁️ Goodbye preview (${on ? "ON ✅" : "OFF ❌"}):\n\n${preview}`, mentions: [B.participant(msg, sender)] }, { quoted: msg });
    }
    return B.send(sock, msg, sender,
        `👋 Goodbye message: ${on ? "ON ✅" : "OFF ❌"}\n\nCurrent text:\n${current}\n\n` +
        "Commands:\n.goodbye on/off\n.goodbye set <text>  ({user}, {group} placeholders)\n.goodbye reset\n.goodbye test");
});
