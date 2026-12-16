// .system — owner-only OS / runtime info. No env, paths, IPs or secrets.
const os = require("os");
const B = require("../utils/bigPack");

function mb(bytes) { return (bytes / 1024 / 1024).toFixed(0) + " MB"; }
function fmtUptime(sec) {
    sec = Math.floor(sec);
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (d ? d + "d " : "") + h + "h " + m + "m " + s + "s";
}

module.exports = B.safe("system", "Owner only: OS, CPU, memory and Node info. Usage: .system", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const cpus = os.cpus() || [];
    const total = os.totalmem(), free = os.freemem();
    const load = os.loadavg().map((n) => n.toFixed(2)).join(" / ");
    const text =
        "🖥️ *System Info*\n\n" +
        "• OS: " + os.type() + " " + os.release() + "\n" +
        "• Platform/Arch: " + os.platform() + " / " + os.arch() + "\n" +
        "• CPU: " + ((cpus[0] && cpus[0].model.trim()) || "unknown") + " × " + cpus.length + "\n" +
        "• Load (1/5/15m): " + load + "\n" +
        "• RAM: " + mb(total - free) + " used / " + mb(total) + " total (" + mb(free) + " free)\n" +
        "• Node: " + process.version + "\n" +
        "• Bot uptime: " + fmtUptime(process.uptime()) + "\n" +
        "• System uptime: " + fmtUptime(os.uptime());
    await B.send(sock, msg, sender, text);
});
