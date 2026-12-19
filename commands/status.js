// .status — overall bot status: online, uptime, command count, memory.
const fs = require("node:fs");
const B = require("../utils/bigPack");

function fmtUptime(sec) {
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    if (d) return `${d}d ${h}h ${m}m`;
    if (h) return `${h}h ${m}m ${s}s`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
}

module.exports = B.safe("status", "Bot status", async (sock, msg, sender) => {
    let commands = 0;
    try { commands = fs.readdirSync(__dirname).filter((f) => f.endsWith(".js")).length; } catch (_e) {}
    const mem = process.memoryUsage();
    const chatType = String(sender).endsWith("@g.us") ? "Group" : "Private chat";
    return B.send(sock, msg, sender,
        "꧁༺ 𝓣𝓱𝓮 𝓢𝔂𝓷𝓭𝓲𝓬𝓪𝓽𝓮 ༻꧂\n" +
        "      𝗛𝗢𝗣𝗘 𝗕𝗢𝗧 — 𝗦𝗧𝗔𝗧𝗨𝗦\n" +
        "━━━━━━━━━━━━\n" +
        "🟢 Status: Online ✅\n" +
        `⏱️ Uptime: ${fmtUptime(process.uptime())}\n` +
        `🧩 Commands loaded: ${commands}\n` +
        `🧠 Memory: ${(mem.rss / 1024 / 1024).toFixed(0)} MB\n` +
        `🟩 Node.js: ${process.version} (${process.platform})\n` +
        `💬 Chat: ${chatType}\n` +
        "━━━━━━━━━━━━\n" +
        "     𝓑𝔂 𝓟𝓻𝓸𝓯𝓮𝓼𝓼𝓸𝓻");
});
