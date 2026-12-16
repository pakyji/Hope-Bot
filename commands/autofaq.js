// .autofaq on/off — auto-answer common FAQ-style questions in this chat.
// Enforcement (integrator, in index.js message handler): when setting
// 'autofaq' is ON and a non-command message looks like a question
// (contains "?" or starts with what/how/kab/kya/kaise/price/time/rules/menu),
// first match it against bucket('keywords')[sender] (phrase match) and send
// that reply; otherwise fall back to a short AI FAQ answer / point to .menu.
// Priority: command > trigger > keywordreply > autofaq (one reply only).
const B = require("../utils/bigPack");

module.exports = B.safe("autofaq", "Auto FAQ on/off. Usage: .autofaq on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "autofaq", "🤖 Auto FAQ");
});
