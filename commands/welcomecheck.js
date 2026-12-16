// welcomecheck.js — .welcomecheck: show welcome/goodbye settings status.
const B = require("../utils/bigPack");

function onOff(v) { return v ? "ON ✅" : "OFF ❌"; }

module.exports = B.safe("welcomecheck", "Welcome/goodbye settings status. Usage: .welcomecheck", async (sock, msg, sender) => {
    const s = B.getGroupSettings(sender) || {};
    // Accept the plain toggle keys plus common aliases, so status stays
    // truthful whichever key the welcome/goodbye toggles write.
    const welcome = s.welcome !== undefined ? s.welcome
        : s.welcomeMsg !== undefined ? s.welcomeMsg
        : s.welcomeMessage;
    const goodbye = s.goodbye !== undefined ? s.goodbye
        : s.goodbyeMsg !== undefined ? s.goodbyeMsg
        : s.goodbyeMessage;
    const lines = [
        "👋 *Welcome / Goodbye status*",
        "",
        `Welcome: ${onOff(!!welcome)}`,
        `Goodbye: ${onOff(!!goodbye)}`,
    ];
    const welcomeText = s.welcomeText || s.welcomeMessageText;
    const goodbyeText = s.goodbyeText || s.goodbyeMessageText;
    if (welcomeText) lines.push("", `Welcome message: ${String(welcomeText).slice(0, 300)}`);
    if (goodbyeText) lines.push("", `Goodbye message: ${String(goodbyeText).slice(0, 300)}`);
    lines.push("", "Change: .welcome on/off · .goodbye on/off");
    await B.send(sock, msg, sender, lines.join("\n"));
});
