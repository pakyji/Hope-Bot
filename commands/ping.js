// ping.js — real latency + uptime + memory, community style.
function fmtUptime(sec) {
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (d) return `${d}d ${h}h ${m}m`;
    if (h) return `${h}h ${m}m ${s}s`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
}

module.exports = {
    name: "ping",
    description: "Bot latency, uptime and memory",
    async execute(sock, msg, sender) {
        const start = Date.now();
        const sent = await sock.sendMessage(sender, { text: "𝗣𝗶𝗻𝗴..." }, { quoted: msg });
        const latency = Date.now() - start;
        const mem = process.memoryUsage();
        const usedMB = (mem.rss / 1024 / 1024).toFixed(0);
        const speed = latency < 300 ? "Lightning fast" : latency < 800 ? "Pretty good" : latency < 1500 ? "A bit slow" : "Very slow";
        const text = `꧁༺ 𝓣𝓱𝓮 𝓢𝔂𝓷𝓭𝓲𝓬𝓪𝓽𝓮 ༻꧂
      𝗛𝗢𝗣𝗘 𝗕𝗢𝗧
━━━━━━━━━━━━

𝗣𝗶𝗻𝗴 » ${latency} ms
𝗦𝗽𝗲𝗲𝗱 » ${speed}
𝗨𝗽𝘁𝗶𝗺𝗲 » ${fmtUptime(process.uptime())}
𝗠𝗲𝗺𝗼𝗿𝘆 » ${usedMB} MB

━━━━━━━━━━━━
     𝓑𝔂 𝓟𝓻𝓸𝓯𝓮𝓼𝓼𝓸𝓻`;
        try {
            await sock.sendMessage(sender, { text, edit: sent.key });
        } catch (_e) {
            await sock.sendMessage(sender, { text }, { quoted: msg });
        }
    },
};
