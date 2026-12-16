// autotranslate.js — .autotranslate on/off (admin): auto-translate
// non-English messages to English in this chat, stored per chat as
// settings[sender].autoTranslate (default OFF).
// Enforcement already exists in utils/autoFeatures.js hookAutoFeatures:
// `if (!replied && s.autoTranslate && text.length > 3 && !/\b(g|gay)\b/i.test(text))`
// via tools.translate({ text, to: "en" }). Detection/translation helpers
// also live in ../autotranslate.js (detectLang/translateAuto).
const B = require("../utils/bigPack");

module.exports = B.safe("autotranslate", "Auto-translate messages to English on/off (admin). Usage: .autotranslate on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "autoTranslate", "🌐 Auto-translate", true);
});
