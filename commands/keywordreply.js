// .keywordreply on/off — auto-reply when a message matches a saved keyword.
// Keywords are managed with .setkeyword / .delkeyword and stored in
// bucket('keywords')[sender] as { keywordLowercase: replyText }.
// Enforcement (integrator, in index.js message handler): when setting
// 'keywordreply' is ON, a non-command, not-fromMe message whose normalised
// text matches a keyword (case-insensitive phrase/word-boundary match)
// gets the saved reply, quoted. See report for priority + cooldown notes.
const B = require("../utils/bigPack");

module.exports = B.safe("keywordreply", "Keyword auto-reply on/off. Usage: .keywordreply on/off (keywords: .setkeyword)", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "keywordreply", "🔑 Keyword Reply");
});
