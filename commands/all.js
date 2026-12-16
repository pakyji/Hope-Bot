// all.js — .all <message>: send one message to every bridge at once
// (.t Telegram, .t2 Telegram2, .t3 Telegram3, .d Discord, .ps PS).
// Professor only. Each bridge reports its own result line; one failure
// never stops the others (see utils/bridgeSend.js).
const B = require("../utils/bigPack");
const { sendToBridge, TEXT_CAP } = require("../utils/bridgeSend");

const USAGE = "🌉 *Send to all bridges*\n" +
    "• .all <message> — sends to .t, .t2, .t3, .d and .ps\n" +
    "Example: .all Game starts in 10 minutes\n" +
    "(Professor only, max " + TEXT_CAP + " characters. PS limit is 500.)";

function formatResults(results) {
    const lines = (results || []).map((r) => {
        if (r.ok) return "✅ " + r.label + ": sent";
        if (/^skipped/i.test(r.error || "")) return "⏭️ " + r.label + ": " + r.error;
        return "❌ " + r.label + ": " + (r.error || "failed");
    });
    const sent = (results || []).filter((r) => r.ok).length;
    return "🌉 *All bridges* (" + sent + "/" + (results || []).length + " sent)\n" + lines.join("\n");
}

module.exports = B.safe("all", "Send a message to all bridges at once (Professor only): .t, .t2, .t3, .d, .ps. Usage: .all <message>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const text = (args || []).join(" ").trim();
    if (!text) return B.send(sock, msg, sender, USAGE);
    if (text.length > TEXT_CAP) {
        return B.send(sock, msg, sender, "❌ Message is too long (" + text.length + "/" + TEXT_CAP + " characters). Please shorten it.");
    }
    const results = await sendToBridge("all", text);
    return B.send(sock, msg, sender, formatResults(results));
});
module.exports.formatResults = formatResults;
