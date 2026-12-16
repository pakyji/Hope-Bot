// .shutdown [off|status] — owner only, SAFE pause (no process.exit).
// Sets the global botPaused/quietMode flags in settings.json (+ in-memory
// global) instead of killing the process, because a hard exit on the host
// would just be restarted by the supervisor anyway — a real permanent stop
// can only be done from the host panel. Honest limit: the main dispatcher
// does not check botPaused yet (no shared-file edit in this pack), so this
// records the pause intent; guaranteed silence = stop from host panel.
const B = require("../utils/bigPack");

function setPaused(value) {
    B.setGroupSetting("global", "botPaused", value);
    B.setGroupSetting("global", "quietMode", value);
    global.__gayBotPaused = value;
}
function isPaused() {
    const s = B.getGroupSettings("global");
    return !!(s.botPaused || s.quietMode || global.__gayBotPaused);
}

module.exports = B.safe("shutdown", "Pause/resume bot flag (owner only). Usage: .shutdown | .shutdown off | .shutdown status", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const arg = String(args[0] || "").toLowerCase();

    if (arg === "status") {
        return B.send(sock, msg, sender,
            `⏸️ *Bot pause status:* ${isPaused() ? "PAUSED (botPaused=true)" : "RUNNING (botPaused=false)"}\n` +
            "Resume: .shutdown off");
    }
    if (arg === "off" || arg === "resume" || arg === "on") {
        // ".shutdown on" reads as "turn shutdown on" to some, "bot on" to
        // others — treat only off/resume as resume to avoid surprises.
        if (arg === "on") {
            return B.send(sock, msg, sender, "I didn't understand that, friend. Pause: .shutdown — Resume: .shutdown off — Status: .shutdown status");
        }
        setPaused(false);
        return B.send(sock, msg, sender, "▶️ *Bot resumed* — botPaused=false, quietMode=false. I'm here, friend.");
    }
    if (arg && arg !== "pause") {
        return B.send(sock, msg, sender, "Usage: .shutdown (pause) | .shutdown off (resume) | .shutdown status");
    }

    setPaused(true);
    return B.send(sock, msg, sender,
        "⏸️ *Bot pause flag set* — botPaused=true, quietMode=true (settings.json, global).\n\n" +
        "To be honest, friend: the process is still running and connected to WhatsApp — " +
        "a hard exit would make the host restart it immediately, so a permanent stop can only be done from the host panel. " +
        "The dispatcher still needs to check botPaused, so if you want guaranteed silence, stop it from the host panel.\n\n" +
        "Resume: .shutdown off");
});
