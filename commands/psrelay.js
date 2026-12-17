// .psrelay on/off/status — Professor only: PS group -> WhatsApp
// auto-relay toggle, through proposta's secret-protected endpoint.
const B = require("../utils/bigPack");
const ps = require("../utils/psBridge");

module.exports = B.safe("psrelay", "PS relay toggle (Professor only). Usage: .psrelay on/off/status", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const action = String((args && args[0]) || "status").toLowerCase();
    if (!["on", "off", "status"].includes(action)) {
        return B.send(sock, msg, sender, "Usage: .psrelay on/off/status");
    }
    if (!ps.psConfigured()) {
        return B.send(sock, msg, sender, "🎮 PS bridge is not configured on the deployment yet, so the relay cannot be checked.");
    }
    try {
        const out = await ps.psRelay(action);
        const state = out.relay ? "ON ✅" : "OFF ❌";
        const text = action === "status"
            ? "🎮 PS relay is " + state + "\nPS group messages " + (out.relay ? "are relayed to the WhatsApp Syndicate group." : "are not relayed to WhatsApp.")
            : "🎮 PS relay turned " + state + (out.relay ? "\nPS group messages will now relay to the WhatsApp Syndicate group." : "\nPS group messages will no longer relay to WhatsApp.");
        await B.send(sock, msg, sender, text);
    } catch (e) {
        await B.send(sock, msg, sender, "❌ Could not reach the first PS bridge to " + (action === "status" ? "check" : "change") + " the PS relay (" + e.message + "). Try again in a bit.");
    }
});
