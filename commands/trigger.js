// .trigger — simple keyword -> action automation for this chat.
//   .trigger hello = reply: Hello friend!
//   .trigger meeting = tagall: The meeting is about to start 📣
//   .trigger meeting = tagall
//   .trigger list                 — show triggers (same as .triggerlist)
//   .trigger del <keyword>        — delete a trigger
// Stored: bucket('triggers')[sender] =
//   { keywordLowercase: { action: "reply"|"tagall", text: "...", createdAt } }
// Enforcement (integrator, in index.js message handler): a non-command,
// not-fromMe message matching a keyword (case-insensitive phrase match)
// runs the action — "reply" sends text quoted; "tagall" sends text with
// mentions = all group participants (DM: plain text). Triggers are always
// active once created; delete to stop. Group: admins only to create/delete.
const B = require("../utils/bigPack");

const MAX_TRIGGERS = 50;
const MAX_WORD = 64;
const MAX_TEXT = 1000;
const HELP = [
    "⚡ Trigger — auto action on a keyword:",
    ".trigger <word> = reply: <text>",
    ".trigger <word> = tagall: <text>",
    ".trigger list · .trigger del <word>",
    "",
    "Example: .trigger meeting = tagall: Meeting time 📣",
].join("\n");

function normWord(w) {
    return String(w || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/^["']|["']$/g, "");
}
function store(sender) {
    const all = B.bucket("triggers");
    if (!all[sender] || typeof all[sender] !== "object") all[sender] = {};
    return all[sender];
}
function listText(map) {
    const keys = Object.keys(map).sort();
    if (!keys.length) return `⚡ There are no triggers in this chat.\n\n${HELP}`;
    const lines = keys.map((k, i) => {
        const t = map[k] || {};
        return `${i + 1}. "${k}" → ${t.action || "reply"}: ${String(t.text || "").slice(0, 80)}`;
    });
    return `⚡ Triggers (${keys.length}/${MAX_TRIGGERS}):\n${lines.join("\n")}\n\nDelete: .trigger del <word>`;
}

module.exports = B.safe("trigger", "Keyword trigger automation. Usage: .trigger word = reply: text | .trigger word = tagall: text | .trigger list | .trigger del word", async (sock, msg, sender, args) => {
    const map = store(sender);
    const input = (args || []).join(" ").trim();
    const lower = input.toLowerCase();

    if (!input || lower === "help") return B.send(sock, msg, sender, `${HELP}\n\n${listText(map)}`);
    if (lower === "list") return B.send(sock, msg, sender, listText(map));

    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;

    const delMatch = input.match(/^(?:del|delete|remove)\s+(.+)$/i);
    if (delMatch) {
        const word = normWord(delMatch[1]);
        if (!Object.prototype.hasOwnProperty.call(map, word)) {
            return B.send(sock, msg, sender, `❌ No trigger named "${word}" was found. List: .triggerlist`);
        }
        delete map[word];
        B.saveState();
        return B.send(sock, msg, sender, `🗑️ Trigger deleted: "${word}"\nRemaining: ${Object.keys(map).length}`);
    }

    // Parse "<word> = <action>: <text>"  (also "->" instead of "=",
    // and bare "<word> = <text>" defaults to reply).
    let word = "", rhs = "";
    const sep = input.match(/^(.+?)\s*(?:=|->)\s*(.*)$/s);
    if (sep) { word = normWord(sep[1]); rhs = sep[2].trim(); }
    else {
        // Fallback: .trigger hello reply Hello friend
        const parts = input.split(/\s+/);
        if (parts.length >= 2 && /^(reply|tagall)$/i.test(parts[1])) {
            word = normWord(parts[0]);
            rhs = `${parts[1].toLowerCase()}: ${parts.slice(2).join(" ")}`.trim();
        }
    }
    if (!word || !rhs) return B.send(sock, msg, sender, HELP);
    if (word.startsWith(".")) return B.send(sock, msg, sender, "❌ A trigger word can't start with '.' (it would clash with commands).");
    if (word.length > MAX_WORD) return B.send(sock, msg, sender, `❌ That trigger word is too long (max ${MAX_WORD} characters).`);

    let action = "reply", text = rhs;
    const act = rhs.match(/^(reply|tagall)\s*[:|]?\s*(.*)$/is);
    if (act) { action = act[1].toLowerCase(); text = act[2].trim(); }
    if (action === "tagall" && !text) text = "📣 Attention everyone!";
    if (!text) return B.send(sock, msg, sender, `❌ Add some text for ${action} too.\nExample: .trigger ${word} = ${action}: Your text`);
    if (text.length > MAX_TEXT) return B.send(sock, msg, sender, `❌ That text is too long (max ${MAX_TEXT} characters).`);

    const existed = Object.prototype.hasOwnProperty.call(map, word);
    if (!existed && Object.keys(map).length >= MAX_TRIGGERS) {
        return B.send(sock, msg, sender, `❌ Limit reached (${MAX_TRIGGERS} triggers). Delete one first: .trigger del <word>`);
    }
    map[word] = { action, text, createdAt: Date.now() };
    B.saveState();
    return B.send(sock, msg, sender, `✅ Trigger ${existed ? "updated" : "saved"}:\n"${word}" → ${action}: ${text.slice(0, 200)}\n\nNow whenever someone types "${word}", this action will run. To stop it: .trigger del ${word}`);
});
