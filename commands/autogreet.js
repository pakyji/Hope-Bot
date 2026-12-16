// autogreet.js — .autogreet on/off (admin): per-chat greeting toggle,
// stored as settings[sender].autoGreet.
// Existing behaviour: daily morning/night greetings (utils/greetings.js,
// allow-listed groups) and welcome/goodbye (utils/autoFeatures.js,
// welcome on unless s.welcome === false).
// INTEGRATOR HOOK (required for enforcement): greetings tick + welcome/
// goodbye handlers must skip a chat when
// `getGroupSettings(jid).autoGreet === false`. Unset (undefined) must
// mean "keep existing behaviour" (ON), so only explicit .autogreet off
// silences greetings in a chat. Status below therefore defaults to ON.
const B = require("../utils/bigPack");

module.exports = B.safe("autogreet", "Auto-greetings (morning/night + welcome) on/off (admin). Usage: .autogreet on/off", async (sock, msg, sender, args) => {
    const v = String((args && args[0]) || "").toLowerCase();
    if (v !== "on" && v !== "off") {
        if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
        const on = B.setting(sender, "autoGreet", true);
        return B.send(sock, msg, sender,
            `👋 Auto-greet (this chat): ${on ? "ON ✅" : "OFF ❌"}\nUsage: .autogreet on/off`);
    }
    await B.toggleCmd(sock, msg, sender, args, "autoGreet", "👋 Auto-greet", true);
});
