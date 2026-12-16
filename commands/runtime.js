// .runtime — bot process runtime: uptime, Node version, memory.
const B = require("../utils/bigPack");

function fmtUptime(sec) {
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    if (d) return `${d}d ${h}h ${m}m ${s}s`;
    if (h) return `${h}h ${m}m ${s}s`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
}

module.exports = B.safe("runtime", "Bot runtime and uptime", async (sock, msg, sender) => {
    const mem = process.memoryUsage();
    const mb = (n) => (n / 1024 / 1024).toFixed(1);
    const started = new Date(Date.now() - process.uptime() * 1000);
    return B.send(sock, msg, sender,
        "⏱️ *Hope Bot — Runtime*\n" +
        "━━━━━━━━━━━━\n" +
        `🟢 Uptime: ${fmtUptime(process.uptime())}\n` +
        `🚀 Started: ${started.toISOString().replace("T", " ").slice(0, 19)} UTC\n` +
        `🟩 Node.js: ${process.version}\n` +
        `💻 Platform: ${process.platform} (${process.arch})\n` +
        `🧠 Memory (RSS): ${mb(mem.rss)} MB\n` +
        `📦 Heap used: ${mb(mem.heapUsed)} / ${mb(mem.heapTotal)} MB\n` +
        `🔢 PID: ${process.pid}`);
});
