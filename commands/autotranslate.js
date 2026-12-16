// autotranslate.js — .autotranslate on/off/status (Professor only):
// global bridge relay auto-translate. When ON, non-English relayed
// messages get an English translation appended below the original
// (utils/autoTranslate.js maybeTranslate, wired into the relays).
// Default OFF, persisted across restarts. Note: this replaces the old
// per-chat admin toggle; the old per-chat setting in autoFeatures is
// separate and untouched by this command.
const B = require("../utils/bigPack");
const autoTranslate = require("../utils/autoTranslate");

const USAGE = "🌐 *Auto-translate (bridges)*\n" +
    "• .autotranslate on — non-English relay messages get an English translation below\n" +
    "• .autotranslate off — relay messages exactly as written\n" +
    "• .autotranslate status — show the current state\n" +
    "(Professor only. Default is OFF.)";

module.exports = B.safe("autotranslate", "Bridge auto-translate to English on/off/status (Professor only). Usage: .autotranslate on/off/status", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const sub = String((args && args[0]) || "").toLowerCase();
    if (sub === "on" || sub === "off") {
        const on = autoTranslate.setEnabled(sub === "on");
        return B.send(sock, msg, sender, on
            ? "🌐 Auto-translate turned ON ✅\nNon-English bridge relay messages will now include an English translation below the original."
            : "🌐 Auto-translate turned OFF ❌\nBridge relay messages will be sent exactly as written.");
    }
    if (sub === "status" || !sub) {
        return B.send(sock, msg, sender,
            "🌐 Auto-translate is currently " + (autoTranslate.isEnabled() ? "ON ✅" : "OFF ❌") + ".\n" + USAGE);
    }
    return B.send(sock, msg, sender, USAGE);
});
