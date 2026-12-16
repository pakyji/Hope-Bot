// .delkeyword <word> — delete a saved keyword auto-reply for this chat.
//   .delkeyword hello
//   .delkeyword            — show saved keywords + usage
// Store: bucket('keywords')[sender] = { keywordLowercase: replyText }
// Group: admins only. DM: allowed (your own chat).
const B = require("../utils/bigPack");

function normWord(w) {
    return String(w || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/^["']|["']$/g, "");
}
function store(sender) {
    const all = B.bucket("keywords");
    if (!all[sender] || typeof all[sender] !== "object") all[sender] = {};
    return all[sender];
}

module.exports = B.safe("delkeyword", "Delete a keyword. Usage: .delkeyword word", async (sock, msg, sender, args) => {
    const map = store(sender);
    const word = normWord((args || []).join(" "));

    if (!word) {
        const keys = Object.keys(map).sort();
        if (!keys.length) return B.send(sock, msg, sender, "🔑 No keywords saved.\nSave one with: .setkeyword hello = Hello everyone!");
        return B.send(sock, msg, sender, `🔑 Keywords:\n${keys.map((k, i) => `${i + 1}. "${k}"`).join("\n")}\n\nUsage: .delkeyword <word>`);
    }

    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;

    if (!Object.prototype.hasOwnProperty.call(map, word)) {
        return B.send(sock, msg, sender, `❌ No keyword named "${word}" found. List: .setkeyword list`);
    }
    delete map[word];
    B.saveState();
    return B.send(sock, msg, sender, `🗑️ Keyword deleted: "${word}"\nRemaining: ${Object.keys(map).length}`);
});
