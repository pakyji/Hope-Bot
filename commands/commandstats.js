// .commandstats — read-only view of bucket('cmdStats').
// The integrator increments counts; this command only reads them.
const B = require("../utils/bigPack");

function countOf(v) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (v && typeof v === "object") {
        for (const k of ["count", "total", "uses", "calls", "n"]) {
            if (typeof v[k] === "number" && Number.isFinite(v[k])) return v[k];
        }
    }
    return 0;
}

module.exports = B.safe("commandstats", "Most-used commands (counts). Usage: .commandstats", async (sock, msg, sender) => {
    const stats = B.bucket("cmdStats") || {};
    const rows = Object.keys(stats)
        .map((name) => ({ name: String(name).replace(/^\./, ""), count: countOf(stats[name]) }))
        .filter((r) => r.count > 0)
        .sort((a, b) => b.count - a.count);
    if (!rows.length) {
        return B.send(sock, msg, sender,
            "📊 No command stats recorded yet, friend — counting has not started yet, or no command has been used.");
    }
    const total = rows.reduce((sum, r) => sum + r.count, 0);
    const top = rows.slice(0, 30);
    const text =
        "📊 *Command Stats*\n" +
        "Total uses: " + total + " • Commands tracked: " + rows.length + "\n\n" +
        top.map((r, i) => (i + 1) + ". ." + r.name + " — " + r.count).join("\n") +
        (rows.length > top.length ? "\n…and " + (rows.length - top.length) + " commands" : "");
    await B.send(sock, msg, sender, text);
});
