// .health — bot memory + uptime snapshot. No secrets, no paths.
const os = require("os");
const B = require("../utils/bigPack");

function mb(bytes) { return (bytes / 1024 / 1024).toFixed(1) + " MB"; }
function fmtUptime(sec) {
    sec = Math.floor(sec);
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (d ? d + "d " : "") + h + "h " + m + "m " + s + "s";
}

module.exports = B.safe("health", "Bot health: memory, uptime, load. Usage: .health", async (sock, msg, sender) => {
    const mem = process.memoryUsage();
    const heapPct = mem.heapTotal ? (mem.heapUsed / mem.heapTotal) * 100 : 0;
    const sysTotal = os.totalmem(), sysFree = os.freemem();
    const sysPct = sysTotal ? ((sysTotal - sysFree) / sysTotal) * 100 : 0;
    const status = heapPct >= 90 || sysPct >= 95 ? "🔴 Heavy load"
        : heapPct >= 75 || sysPct >= 85 ? "🟡 Some load" : "🟢 Healthy";
    const text =
        "❤️ *Bot Health* — " + status + "\n\n" +
        "• Uptime: " + fmtUptime(process.uptime()) + "\n" +
        "• RSS memory: " + mb(mem.rss) + "\n" +
        "• Heap: " + mb(mem.heapUsed) + " / " + mb(mem.heapTotal) + " (" + heapPct.toFixed(0) + "%)\n" +
        "• External: " + mb(mem.external || 0) + "\n" +
        "• System RAM: " + sysPct.toFixed(0) + "% used (" + mb(sysFree) + " free)\n" +
        "• Load (1/5/15m): " + os.loadavg().map((n) => n.toFixed(2)).join(" / ") + "\n" +
        "• Node: " + process.version;
    await B.send(sock, msg, sender, text);
});
