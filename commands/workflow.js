// .workflow — friendly front-end for simple keyword -> action automations.
// Same store as .trigger: bucket('triggers')[sender] =
//   { keywordLowercase: { action: "reply"|"tagall", text: "...", createdAt } }
//   .workflow                     — help + current workflows
//   .workflow add <word> = reply: <text>
//   .workflow add <word> = tagall: <text>
//   .workflow list                — same as .triggerlist
//   .workflow del <word>
// Enforcement lives in the index.js integrator (see trigger.js header):
// matching non-command messages run the action; always active once created.
// Group: admins only to create/delete.
const B = require("../utils/bigPack");

const MAX_TRIGGERS = 50;
const MAX_WORD = 64;
const MAX_TEXT = 1000;
const HELP = [
    "🔁 Workflow — automatic action on a keyword:",
    ".workflow add <word> = reply: <text>",
    ".workflow add <word> = tagall: <text>",
    ".workflow list · .workflow del <word>",
    "",
    "Example: .workflow add meeting = tagall: Meeting time 📣",
    "(.trigger does the same thing; both use the same list)",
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
    if (!keys.length) return `🔁 There are no workflows/triggers in this chat.\n\n${HELP}`;
    const lines = keys.map((k, i) => {
        const t = map[k] || {};
        return `${i + 1}. "${k}" → ${t.action || "reply"}: ${String(t.text || "").slice(0, 80)}`;
    });
    return `🔁 Workflows (${keys.length}/${MAX_TRIGGERS}):\n${lines.join("\n")}\n\nDelete: .workflow del <word>`;
}

module.exports = B.safe("workflow", "Keyword workflow automation. Usage: .workflow add word = reply: text | .workflow list | .workflow del word", async (sock, msg, sender, args) => {
    const map = store(sender);
    let input = (args || []).join(" ").trim();
    const lower = input.toLowerCase();

    if (!input || lower === "help") return B.send(sock, msg, sender, `${HELP}\n\n${listText(map)}`);
    if (lower === "list") return B.send(sock, msg, sender, listText(map));

    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;

    const delMatch = input.match(/^(?:del|delete|remove)\s+(.+)$/i);
    if (delMatch) {
        const word = normWord(delMatch[1]);
        if (!Object.prototype.hasOwnProperty.call(map, word)) {
            return B.send(sock, msg, sender, `❌ No workflow named "${word}" found. List: .triggerlist`);
        }
        delete map[word];
        B.saveState();
        return B.send(sock, msg, sender, `🗑️ Workflow deleted: "${word}"\nRemaining: ${Object.keys(map).length}`);
    }

    input = input.replace(/^(?:add|create|new)\s+/i, "");

    // Parse "<word> = <action>: <text>" (also "->"; bare text = reply).
    let word = "", rhs = "";
    const sep = input.match(/^(.+?)\s*(?:=|->)\s*(.*)$/s);
    if (sep) { word = normWord(sep[1]); rhs = sep[2].trim(); }
    else {
        const parts = input.split(/\s+/);
        if (parts.length >= 2 && /^(reply|tagall)$/i.test(parts[1])) {
            word = normWord(parts[0]);
            rhs = `${parts[1].toLowerCase()}: ${parts.slice(2).join(" ")}`.trim();
        }
    }
    if (!word || !rhs) return B.send(sock, msg, sender, HELP);
    if (word.startsWith(".")) return B.send(sock, msg, sender, "❌ A workflow word cannot start with '.' (it would clash with commands).");
    if (word.length > MAX_WORD) return B.send(sock, msg, sender, `❌ Workflow word is too long (max ${MAX_WORD} characters).`);

    let action = "reply", text = rhs;
    const act = rhs.match(/^(reply|tagall)\s*[:|]?\s*(.*)$/is);
    if (act) { action = act[1].toLowerCase(); text = act[2].trim(); }
    if (action === "tagall" && !text) text = "📣 Attention everyone!";
    if (!text) return B.send(sock, msg, sender, `❌ Provide text for ${action} too.\nExample: .workflow add ${word} = ${action}: Your text`);
    if (text.length > MAX_TEXT) return B.send(sock, msg, sender, `❌ Text is too long (max ${MAX_TEXT} characters).`);

    const existed = Object.prototype.hasOwnProperty.call(map, word);
    if (!existed && Object.keys(map).length >= MAX_TRIGGERS) {
        return B.send(sock, msg, sender, `❌ Limit reached (${MAX_TRIGGERS} workflows). Delete one first: .workflow del <word>`);
    }
    map[word] = { action, text, createdAt: Date.now() };
    B.saveState();
    return B.send(sock, msg, sender, `✅ Workflow ${existed ? "updated" : "saved"}:\n"${word}" → ${action}: ${text.slice(0, 200)}\n\nNow whenever someone types "${word}", this action will run. To turn it off: .workflow del ${word}`);
});
