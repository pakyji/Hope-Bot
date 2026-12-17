// pschat.js — .pschat on/off/status: Owner only. owner and
// ps1 keep talking in the PS group when ON; OFF = normal.
const { isOwner, psChat, ps2Configured } = require("../utils/psBridge");
let chatOverride = null; // test hook only
const cmd = {
    name: "pschat",
    description: "PS group chat toggle: .pschat on/off/status",
    async execute(sock, msg, sender, args) {
        if (!(await isOwner(sock, msg))) return;
        const action = String((args && args[0]) || "status").toLowerCase();
        if (!["on", "off", "status"].includes(action)) {
            return await sock.sendMessage(sender, { text: "Usage: .pschat on/off/status" }, { quoted: msg });
        }
        if (!chatOverride && !ps2Configured()) {
            return await sock.sendMessage(sender, { text: "🎮 Second PS bridge is not configured yet." }, { quoted: msg });
        }
        try {
            const out = chatOverride ? await chatOverride(action) : await psChat(action);
            const state = out.pschat ? "ON ✅" : "OFF ❌";
            const text = action === "status"
                ? "🎮 PS chat is " + state
                : "🎮 PS chat turned " + state + (out.pschat ? "\nBoth PS accounts will keep talking." : "\nBack to normal.");
            await sock.sendMessage(sender, { text }, { quoted: msg });
        } catch (e) {
            await sock.sendMessage(sender, { text: "❌ Could not reach the second PS bridge (" + e.message + "). Try again in a bit." }, { quoted: msg });
        }
    },
};
cmd._setChat = (fn) => { chatOverride = fn || null; };
module.exports = cmd;
