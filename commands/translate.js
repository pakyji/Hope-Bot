// .translate — translate text with MyMemory (free, no key).
// Accepts: .translate to Italian hello world  |  .translate in Urdu good morning
//          .translate hello world to Italian  |  .translate hello world (defaults to English)
// Example: .translate to Urdu I love you
const { translate } = require("../tools");

function parseTranslate(text) {
    let m = text.match(/^to\s+([A-Za-z]+)\s+(.+)$/i);
    if (m) return { target: m[1], text: m[2].trim() };
    m = text.match(/^in\s+([A-Za-z]+)\s+(.+)$/i);
    if (m) return { target: m[1], text: m[2].trim() };
    m = text.match(/^(.+?)\s+(?:to|in)\s+([A-Za-z]+)\s*$/i);
    if (m) return { target: m[2], text: m[1].trim() };
    return { target: "English", text };
}

module.exports = {
    name: "translate",
    description: "Translate text. Usage: .translate to <language> <text>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return await sock.sendMessage(sender, {
                text: "Usage: .translate to <language> <text>\nExample: .translate to Urdu I love you\n(Without 'to <language>' it translates to English.)"
            }, { quoted: msg });
        }
        try {
            await sock.sendPresenceUpdate("composing", sender);
            const { target, text } = parseTranslate(args.join(" "));
            const out = await translate({ text, target });
            return await sock.sendMessage(sender, {
                text: `🌐 ${target}: ${out}`
            }, { quoted: msg });
        } catch (error) {
            console.error("Translate command error:", error);
            await sock.sendMessage(sender, { text: "❌ Translation failed. Try again in a bit." }, { quoted: msg });
        }
    }
};
