// bridgeStatus.js — build the .bridge status text from real bridge
// states. Pure formatting: callers pass live status objects, this
// never guesses. Unknown stays "unknown".
function fmtUptime(sec) {
    sec = Math.floor(sec || 0);
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (d ? d + "d " : "") + h + "h " + m + "m " + s + "s";
}

function telegramLine(cmd, st) {
    if (!st || !st.configured) {
        if (st && st.apiCreds === "partial") return "✈️ " + cmd + " Telegram: idle — API credentials incomplete (set both env, then restart)";
        return "✈️ " + cmd + " Telegram: idle — not configured";
    }
    const mode = st.mode === "bot" ? "badge bot" : "own account";
    if (!st.loggedIn) {
        return "✈️ " + cmd + " Telegram (" + mode + "): login needed — " + cmd + " login +<number> in private chat";
    }
    const who = st.username ? " as @" + st.username : "";
    const chat = st.chat && st.chat.title ? "chat: " + st.chat.title : "no chat chosen (" + cmd + " chats)";
    return "✈️ " + cmd + " Telegram (" + mode + "): connected" + who + " ✅ · " + chat + " · relay ON";
}

function discordLine(st) {
    if (!st || !st.configured) return "🎮 .d Discord: idle — token not set";
    const who = st.username ? " as " + st.username : "";
    const chan = st.channel && st.channel.name
        ? "channel: #" + st.channel.name + (st.channel.guild ? " (" + st.channel.guild + ")" : "")
        : "no channel chosen (.d channels)";
    if (!st.connected) return "🎮 .d Discord: configured" + who + ", gateway connecting… · " + chan;
    return "🎮 .d Discord: connected" + who + " ✅ · " + chan + " · relay ON";
}

function psLine(ps) {
    // ps: {configured, relay: true|false|null, error}
    if (!ps || !ps.configured) return "🎮 .ps PS group: idle — bridge not configured";
    if (ps.relay === true) return "🎮 .ps PS group: connected ✅ · relay ON (.psrelay off to stop)";
    if (ps.relay === false) return "🎮 .ps PS group: connected ✅ · relay OFF (.psrelay on to start)";
    return "🎮 .ps PS group: configured · relay status unknown (first PS bridge did not answer)";
}

function buildBridgeStatus(input) {
    const i = input || {};
    const lines = [
        "🌉 HOPE BOT BRIDGES",
        "WhatsApp bot: online ✅ · v" + (i.version || "?") + " · uptime " + fmtUptime(i.uptimeSec),
        telegramLine(".t", i.telegram1),
        telegramLine(".t2", i.telegram2),
        discordLine(i.discord),
        psLine(i.ps),
    ];
    return lines.join("\n");
}

module.exports = { buildBridgeStatus, telegramLine, discordLine, psLine, fmtUptime };
