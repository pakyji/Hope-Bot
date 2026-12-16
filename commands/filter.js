// filter.js — .filter <word> add a filtered word; .filter / .filter list shows list.
// Stored per-chat in bucket('filters')[sender]. Admin-only in groups.
const B = require("../utils/bigPack");

const MAX_WORDS = 100;
const MAX_LEN = 50;

function listFor(sender) {
    const filters = B.bucket("filters");
    if (!Array.isArray(filters[sender])) filters[sender] = [];
    return filters[sender];
}
function showList(sock, msg, sender, list) {
    if (!list.length) {
        return B.send(sock, msg, sender, "🚫 The filter list is empty.\nUsage: .filter <word>\nRemove: .unfilter <word>");
    }
    const lines = list.map((w, i) => `${i + 1}. ${w}`);
    return B.send(sock, msg, sender, `🚫 *Filtered words (${list.length})*\n\n${lines.join("\n")}\n\nAdd: .filter <word>\nRemove: .unfilter <word>`);
}

module.exports = B.safe("filter", "Add/list filtered words. Usage: .filter <word> | .filter list", async (sock, msg, sender, args) => {
    const word = (args || []).join(" ").trim().toLowerCase().replace(/\s+/g, " ");
    const list = listFor(sender);
    if (!word || word === "list") return showList(sock, msg, sender, list);
    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
    if (word.length > MAX_LEN) return B.send(sock, msg, sender, `❌ That word is too long (max ${MAX_LEN} characters).`);
    if (list.includes(word)) return B.send(sock, msg, sender, `ℹ️ "${word}" is already on the filter list.`);
    if (list.length >= MAX_WORDS) return B.send(sock, msg, sender, `❌ The filter list is full (max ${MAX_WORDS} words). Remove something first with .unfilter.`);
    list.push(word);
    B.saveState();
    await B.send(sock, msg, sender, `🚫 Added "${word}" to the filter list. (Total: ${list.length})`);
});
