// .triggerlist — list this chat's keyword triggers/workflows (+ keyword count).
// Store: bucket('triggers')[sender] =
//   { keywordLowercase: { action: "reply"|"tagall", text: "...", createdAt } }
// Keywords (bucket('keywords')[sender]) are only counted here; full list via
// .setkeyword list. Anyone can view; create/delete via .trigger/.workflow.
const B = require("../utils/bigPack");

module.exports = B.safe("triggerlist", "List keyword triggers/workflows. Usage: .triggerlist", async (sock, msg, sender, _args) => {
    const all = B.bucket("triggers");
    const map = (all[sender] && typeof all[sender] === "object") ? all[sender] : {};
    const keys = Object.keys(map).sort();

    const kwAll = B.bucket("keywords");
    const kwCount = (kwAll[sender] && typeof kwAll[sender] === "object") ? Object.keys(kwAll[sender]).length : 0;

    if (!keys.length) {
        return B.send(sock, msg, sender, [
            "⚡ There are no triggers/workflows in this chat.",
            "Create one: .trigger meeting = tagall: Meeting time 📣",
            "Or: .workflow add hello = reply: Hello friend!",
            kwCount ? `\n🔑 Saved keywords: ${kwCount} (list: .setkeyword list)` : "",
        ].join("\n").trim());
    }

    const lines = keys.map((k, i) => {
        const t = map[k] || {};
        return `${i + 1}. "${k}" → ${t.action || "reply"}: ${String(t.text || "").slice(0, 80)}`;
    });
    return B.send(sock, msg, sender, [
        `⚡ Triggers/Workflows (${keys.length}):`,
        ...lines,
        "",
        "Add: .trigger <word> = reply: <text> · Delete: .trigger del <word>",
        kwCount ? `🔑 Keywords: ${kwCount} (list: .setkeyword list · on/off: .keywordreply)` : "🔑 Keywords: 0 (.setkeyword word = reply)",
    ].join("\n"));
});
