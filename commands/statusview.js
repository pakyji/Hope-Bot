// statusview.js — .statusview on/off: owner-only global toggle.
// Enforcement: utils/autoFeatures.js reads getGroupSettings("__global").statusView
// on status@broadcast messages (integrator hooks hookAutoFeatures in index.js).
const B = require("../utils/bigPack");

module.exports = B.safe("statusview", "Auto-view WhatsApp statuses on/off (owner, global)", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const v = String((args && args[0]) || "").toLowerCase();
    if (v !== "on" && v !== "off") {
        const cur = B.setting("__global", "statusView", false);
        return B.send(sock, msg, sender, `👀 Status auto-view: ${cur ? "ON ✅" : "OFF ❌"}\nUsage: .statusview on/off`);
    }
    B.setGroupSetting("__global", "statusView", v === "on");
    return B.send(sock, msg, sender, `👀 Status auto-view set to ${v === "on" ? "ON ✅" : "OFF ❌"} (global).`);
});
