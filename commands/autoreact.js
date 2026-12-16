// autoreact.js — .autoreact on/off (admin): auto-react ❤️/🔥/👍/😂/⚔️
// to messages in this chat, stored per chat as
// settings[sender].autoReact (default OFF).
// Enforcement already exists in utils/autoFeatures.js hookAutoFeatures:
// `if (s.autoReact) sock.sendMessage(jid, { react: { text: B.pick([...]), key: msg.key } })`
// (skips own messages via the fromMe guard at handler entry).
const B = require("../utils/bigPack");

module.exports = B.safe("autoreact", "Auto-react to messages on/off (admin). Usage: .autoreact on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "autoReact", "❤️ Auto-react", true);
});
