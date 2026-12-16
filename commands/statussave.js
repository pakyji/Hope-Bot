// statussave.js — .statussave on/off: owner-only global toggle.
// Enforcement: utils/autoFeatures.js reads getGroupSettings("__global").statusSave
// on status@broadcast messages (integrator hooks hookAutoFeatures in index.js).
const B = require("../utils/bigPack");

module.exports = B.safe("statussave", "Auto-save WhatsApp status media to owner on/off (owner, global)", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const v = String((args && args[0]) || "").toLowerCase();
    if (v !== "on" && v !== "off") {
        const cur = B.setting("__global", "statusSave", false);
        return B.send(sock, msg, sender, `📥 Status auto-save: ${cur ? "ON ✅" : "OFF ❌"}\nUsage: .statussave on/off`);
    }
    B.setGroupSetting("__global", "statusSave", v === "on");
    return B.send(sock, msg, sender, `📥 Status auto-save set to ${v === "on" ? "ON ✅" : "OFF ❌"} (global).`);
});
