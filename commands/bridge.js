// .bridge — Professor only: real status of every bridge in one message.
const B = require("../utils/bigPack");
const telegram = require("../utils/telegramBridge");
const discord = require("../utils/discordBridge");
const ps = require("../utils/psBridge");
const { buildBridgeStatus } = require("../utils/bridgeStatus");
const { getT3Status } = require("../utils/bridgeSend");
const autoTranslate = require("../utils/autoTranslate");
let VERSION = "?";
try { VERSION = require("../utils/version.json").version || "?"; } catch (e) {}

// .t3 line from the dynamically-resolved Telegram3 bridge; honest
// unknown/idle when the module or its status is not available yet.
function telegram3Line() {
    let info = { available: false, status: null };
    try { info = getT3Status(); } catch (e) { /* honest unknown below */ }
    if (!info.available) return "✈️ .t3 Telegram3: idle — bridge not available yet";
    const st = info.status;
    if (!st) return "✈️ .t3 Telegram3: status unknown";
    if (!st.configured) {
        if (st.apiCreds === "partial") return "✈️ .t3 Telegram3: idle — API credentials incomplete (set both env, then restart)";
        return "✈️ .t3 Telegram3: idle — not configured";
    }
    const mode = st.mode === "bot" ? "badge bot" : "own account";
    if (!st.loggedIn) {
        return "✈️ .t3 Telegram3 (" + mode + "): login needed — .t3 login +<number> in private chat";
    }
    const who = st.username ? " as @" + st.username : "";
    const chat = st.chat && st.chat.title ? "chat: " + st.chat.title : "no chat chosen (.t3 chats)";
    return "✈️ .t3 Telegram3 (" + mode + "): connected" + who + " ✅ · " + chat + " · relay ON";
}

function extraLines() {
    const lines = [telegram3Line()];
    try {
        lines.push("🌐 Auto-translate: " + (autoTranslate.isEnabled() ? "ON ✅" : "OFF ❌") + " (.autotranslate on/off)");
    } catch (e) {
        lines.push("🌐 Auto-translate: status unknown");
    }
    try {
        const bschedule = require("./bschedule");
        const n = bschedule.pendingCount();
        lines.push("📅 Bridge schedules pending: " + n + (n ? " (.bschedule list)" : ""));
    } catch (e) {
        lines.push("📅 Bridge schedules pending: unknown");
    }
    return lines;
}

module.exports = B.safe("bridge", "Bridge status (Professor only): Telegram .t/.t2/.t3, Discord .d, PS .ps + relay, auto-translate, schedules. Usage: .bridge", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    let psState = { configured: ps.psConfigured(), relay: null };
    if (psState.configured) {
        try { psState.relay = (await ps.psRelay("status")).relay; }
        catch (e) { psState.relay = null; } // honest unknown, never guessed
    }
    const text = buildBridgeStatus({
        version: VERSION,
        uptimeSec: process.uptime(),
        telegram1: telegram.account1.status(),
        telegram2: telegram.account2.status(),
        discord: discord.status(),
        ps: psState,
    }) + "\n" + extraLines().join("\n");
    await B.send(sock, msg, sender, text);
});
module.exports.telegram3Line = telegram3Line;
module.exports.extraLines = extraLines;
