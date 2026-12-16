// todo.js — .todo add/list/del/done: per-user personal to-do list.
const B = require("../utils/bigPack");

const MAX_ITEMS = 50;
const MAX_LEN = 500;

function listFor(user) {
    const b = B.bucket("todos");
    if (!Array.isArray(b[user])) b[user] = [];
    return b[user];
}
function render(items) {
    if (!items.length) return "✅ Your todo list is empty, friend.\n\n.todo add <task> — new task\n.todo list — all tasks\n.todo done <number>\n.todo del <number>";
    const pending = items.filter((it) => !it.done).length;
    const lines = items.map((it, i) => `${i + 1}. ${it.done ? "✅" : "⬜"} ${it.text}`);
    return `✅ *Your Todo List* (${pending} pending / ${items.length} total)\n\n${lines.join("\n")}\n\n.todo add <task> | .todo done <n> | .todo del <n>`;
}
function indexArg(args, items) {
    const n = parseInt(args[1], 10);
    return Number.isInteger(n) && n >= 1 && n <= items.length ? n - 1 : -1;
}

module.exports = B.safe("todo", "Personal todo list: add/list/del/done", async (sock, msg, sender, args) => {
    const user = B.userKey(msg, sender);
    const items = listFor(user);
    const sub = String(args[0] || "list").toLowerCase();

    if (sub === "list" || sub === "show") return B.send(sock, msg, sender, render(items));

    if (sub === "add") {
        const text = args.slice(1).join(" ").trim().slice(0, MAX_LEN);
        if (!text) return B.send(sock, msg, sender, "Usage: .todo add <task>");
        if (items.length >= MAX_ITEMS) return B.send(sock, msg, sender, `✅ Todo list is full (${MAX_ITEMS} max), friend — delete something first.`);
        items.push({ text, done: false, at: Date.now() });
        B.saveState();
        return B.send(sock, msg, sender, `⬜ Todo #${items.length} added: ${text}`);
    }

    if (sub === "del" || sub === "delete" || sub === "remove") {
        const i = indexArg(args, items);
        if (i < 0) return B.send(sock, msg, sender, `Usage: .todo del <1-${items.length || 1}>`);
        const [gone] = items.splice(i, 1);
        B.saveState();
        return B.send(sock, msg, sender, `🗑️ Todo deleted: ${gone.text}`);
    }

    if (sub === "done") {
        const i = indexArg(args, items);
        if (i < 0) return B.send(sock, msg, sender, `Usage: .todo done <1-${items.length || 1}>`);
        if (items[i].done) return B.send(sock, msg, sender, `✅ Todo #${i + 1} is already done: ${items[i].text}`);
        items[i].done = true;
        B.saveState();
        const pending = items.filter((it) => !it.done).length;
        return B.send(sock, msg, sender, `✅ Well done, friend! Todo #${i + 1} done: ${items[i].text}\n(${pending} pending left)`);
    }

    // ".todo <task>" with no subcommand = quick add.
    const text = args.join(" ").trim().slice(0, MAX_LEN);
    if (items.length >= MAX_ITEMS) return B.send(sock, msg, sender, `✅ Todo list is full (${MAX_ITEMS} max), friend — delete something first.`);
    items.push({ text, done: false, at: Date.now() });
    B.saveState();
    return B.send(sock, msg, sender, `⬜ Todo #${items.length} added: ${text}`);
});
