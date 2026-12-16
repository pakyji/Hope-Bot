// unfilter.js — .unfilter <word|number> remove a filtered word; no arg / list shows list.
// Stored per-chat in bucket('filters')[sender]. Admin-only in groups.
const B = require("../utils/bigPack");

function listFor(sender) {
    const filters = B.bucket("filters");
    if (!Array.isArray(filters[sender])) filters[sender] = [];
    return filters[sender];
}
function showList(sock, msg, sender, list) {
    if (!list.length) {
        return B.send(sock, msg, sender, "🚫 The filter list is empty, friend — there's nothing to remove.\nAdd: .filter <word>");
    }
    const lines = list.map((w, i) => `${i + 1}. ${w}`);
    return B.send(sock, msg, sender, `🚫 *Filtered words (${list.length})*\n\n${lines.join("\n")}\n\nRemove: .unfilter <word> or .unfilter <number>`);
}

module.exports = B.safe("unfilter", "Remove a filtered word. Usage: .unfilter <word|number> | .unfilter list", async (sock, msg, sender, args) => {
    const word = (args || []).join(" ").trim().toLowerCase().replace(/\s+/g, " ");
    const list = listFor(sender);
    if (!word || word === "list") return showList(sock, msg, sender, list);
    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;
    let idx = list.indexOf(word);
    if (idx === -1 && /^\d+$/.test(word)) {
        const n = parseInt(word, 10);
        if (n >= 1 && n <= list.length) idx = n - 1;
    }
    if (idx === -1) return B.send(sock, msg, sender, `ℹ️ "${word}" is not on the filter list, friend. To see the list: .filter list`);
    const [removed] = list.splice(idx, 1);
    B.saveState();
    await B.send(sock, msg, sender, `✅ "${removed}" removed from the filter list. (Total: ${list.length})`);
});
