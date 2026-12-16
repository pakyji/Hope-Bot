// notes.js — .notes add/list/del/done: per-user personal notes.
const B = require("../utils/bigPack");

const MAX_ITEMS = 50;
const MAX_LEN = 500;

function listFor(user) {
    const b = B.bucket("notes");
    if (!Array.isArray(b[user])) b[user] = [];
    return b[user];
}
function render(items) {
    if (!items.length) return "📝 Your notes are empty, friend.\n\n.notes add <text> — new note\n.notes list — all notes\n.notes done <number>\n.notes del <number>";
    const lines = items.map((it, i) => `${i + 1}. ${it.done ? "✅" : "📝"} ${it.text}`);
    return `📝 *Your Notes* (${items.length})\n\n${lines.join("\n")}\n\n.notes add <text> | .notes done <n> | .notes del <n>`;
}
function indexArg(args, items) {
    const n = parseInt(args[1], 10);
    return Number.isInteger(n) && n >= 1 && n <= items.length ? n - 1 : -1;
}

module.exports = B.safe("notes", "Personal notes: add/list/del/done", async (sock, msg, sender, args) => {
    const user = B.userKey(msg, sender);
    const items = listFor(user);
    const sub = String(args[0] || "list").toLowerCase();

    if (sub === "list" || sub === "show") return B.send(sock, msg, sender, render(items));

    if (sub === "add") {
        const text = args.slice(1).join(" ").trim().slice(0, MAX_LEN);
        if (!text) return B.send(sock, msg, sender, "Usage: .notes add <text>");
        if (items.length >= MAX_ITEMS) return B.send(sock, msg, sender, `📝 Notes are full (${MAX_ITEMS} max), friend. Delete some first.`);
        items.push({ text, done: false, at: Date.now() });
        B.saveState();
        return B.send(sock, msg, sender, `📝 Note #${items.length} saved: ${text}`);
    }

    if (sub === "del" || sub === "delete" || sub === "remove") {
        const i = indexArg(args, items);
        if (i < 0) return B.send(sock, msg, sender, `Usage: .notes del <1-${items.length || 1}>`);
        const [gone] = items.splice(i, 1);
        B.saveState();
        return B.send(sock, msg, sender, `🗑️ Note deleted: ${gone.text}`);
    }

    if (sub === "done") {
        const i = indexArg(args, items);
        if (i < 0) return B.send(sock, msg, sender, `Usage: .notes done <1-${items.length || 1}>`);
        if (items[i].done) return B.send(sock, msg, sender, `✅ Note #${i + 1} is already done: ${items[i].text}`);
        items[i].done = true;
        B.saveState();
        return B.send(sock, msg, sender, `✅ Note #${i + 1} done: ${items[i].text}`);
    }

    // ".notes <text>" with no subcommand = quick add.
    const text = args.join(" ").trim().slice(0, MAX_LEN);
    if (items.length >= MAX_ITEMS) return B.send(sock, msg, sender, `📝 Notes are full (${MAX_ITEMS} max), friend. Delete some first.`);
    items.push({ text, done: false, at: Date.now() });
    B.saveState();
    return B.send(sock, msg, sender, `📝 Note #${items.length} saved: ${text}`);
});
