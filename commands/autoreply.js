// autoreply.js — .autoreply on/off (admin): per-chat gate for GAY's EXISTING
// auto-reply (../autoReply.js maybeAutoReply).
//
// Existing behaviour this does NOT replace: global config/env switch
// (AUTO_REPLY / config.autoReply.enabled), group allow-list, and
// addressed-only replies (pinged, called "gay", or replied-to) — never
// every message. This toggle is only a per-chat override stored as
// settings[sender].autoReplyCmd.
// INTEGRATOR HOOK (required for enforcement): in maybeAutoReply(), before
// replying, `if (getGroupSettings(sender).autoReplyCmd === false) return false;`
// Unset (undefined) must mean "keep existing behaviour" (ON where the
// global config allows it), so only an explicit .autoreply off disables
// a chat. Status below therefore defaults to ON, unlike plain toggles.
const B = require("../utils/bigPack");

module.exports = B.safe("autoreply", "Per-chat auto-reply on/off (admin). Usage: .autoreply on/off", async (sock, msg, sender, args) => {
    const v = String((args && args[0]) || "").toLowerCase();
    if (v !== "on" && v !== "off") {
        if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
        const on = B.setting(sender, "autoReplyCmd", true);
        return B.send(sock, msg, sender,
            `🤖 Auto-reply (this chat): ${on ? "ON ✅" : "OFF ❌"}\n` +
            `Note: the global config + allow-list still apply, and GAY only replies when pinged, called "gay", or replied to.\n` +
            `Usage: .autoreply on/off`);
    }
    await B.toggleCmd(sock, msg, sender, args, "autoReplyCmd", "🤖 Auto-reply", true);
});
