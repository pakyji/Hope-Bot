// .setkeyword <word> = <reply> — save a keyword auto-reply for this chat.
//   .setkeyword hello = Hello, friend!
//   .setkeyword good morning = Good morning ☀️
//   .setkeyword list            — show saved keywords
// Stored: bucket('keywords')[sender] = { keywordLowercase: replyText }
// Replies fire only when .keywordreply is ON (enforcement in index.js).
// Group: admins only. DM: allowed (your own chat).
const B = require("../utils/bigPack");

const MAX_KEYWORDS = 50;
const MAX_WORD = 64;
const MAX_REPLY = 1000;

function normWord(w) {
    return String(w || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/^["']|["']$/g, "");
}
function store(sender) {
    const all = B.bucket("keywords");
    if (!all[sender] || typeof all[sender] !== "object") all[sender] = {};
    return all[sender];
}
function listText(map) {
    const keys = Object.keys(map);
    if (!keys.length) return "🔑 No keywords are saved in this chat.\nUsage: .setkeyword hello = Hello!";
    const lines = keys.sort().map((k, i) => `${i + 1}. "${k}" → ${String(map[k]).slice(0, 80)}`);
    return `🔑 Keywords (${keys.length}/${MAX_KEYWORDS}):\n${lines.join("\n")}\n\nDelete: .delkeyword <word> · On/Off: .keywordreply on/off`;
}

module.exports = B.safe("setkeyword", "Save keyword auto-reply. Usage: .setkeyword word = reply | .setkeyword list", async (sock, msg, sender, args) => {
    const map = store(sender);
    const input = (args || []).join(" ").trim();

    if (!input || input.toLowerCase() === "list") return B.send(sock, msg, sender, listText(map));

    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;

    let word, reply;
    const eq = input.indexOf("=");
    if (eq > 0) {
        word = normWord(input.slice(0, eq));
        reply = input.slice(eq + 1).trim();
    } else {
        // Fallback: .setkeyword hello Hello
        const parts = input.split(/\s+/);
        word = normWord(parts[0]);
        reply = parts.slice(1).join(" ").trim();
    }

    if (!word || !reply) {
        return B.send(sock, msg, sender, "Usage: .setkeyword <word> = <reply>\nExample: .setkeyword hello = Hello, friend!");
    }
    if (word.startsWith(".")) return B.send(sock, msg, sender, "❌ A keyword cannot start with '.' (it would clash with a command).");
    if (word.length > MAX_WORD) return B.send(sock, msg, sender, `❌ Keyword is too long (max ${MAX_WORD} characters).`);
    if (reply.length > MAX_REPLY) return B.send(sock, msg, sender, `❌ Reply is too long (max ${MAX_REPLY} characters).`);

    const existed = Object.prototype.hasOwnProperty.call(map, word);
    if (!existed && Object.keys(map).length >= MAX_KEYWORDS) {
        return B.send(sock, msg, sender, `❌ Limit reached (${MAX_KEYWORDS} keywords). Delete one first: .delkeyword <word>`);
    }
    map[word] = reply;
    B.saveState();
    return B.send(sock, msg, sender, `✅ Keyword ${existed ? "updated" : "saved"}:\n"${word}" → ${reply.slice(0, 200)}\n\n.keywordreply must be on for auto-replies.`);
});
