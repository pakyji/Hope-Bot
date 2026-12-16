// .balance — show coins/XP/level + daily/work availability. Usage: .balance [@user]
const B = require("../utils/bigPack");

function ecoUser(key) {
    const eco = B.bucket("eco");
    if (!eco[key] || typeof eco[key] !== "object") eco[key] = { coins: 0, xp: 0, lastDaily: 0, lastWork: 0 };
    const u = eco[key];
    u.coins = +u.coins || 0; u.xp = +u.xp || 0;
    u.lastDaily = +u.lastDaily || 0; u.lastWork = +u.lastWork || 0;
    return u;
}
function targetKey(msg, sender) {
    const m = B.mentionsOf(msg);
    if (m && m[0]) return String(m[0]).split("@")[0].split(":")[0];
    return B.userKey(msg, sender);
}
function waitText(ms) {
    if (ms <= 0) return "ready ✅";
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h ? `in ${h}h ${m}m` : `in ${Math.max(1, m)}m`;
}

module.exports = B.safe("balance", "Show your coins and XP. Usage: .balance [@user]", async (sock, msg, sender) => {
    const key = targetKey(msg, sender);
    const u = ecoUser(key);
    const now = Date.now();
    const level = Math.floor(u.xp / 100) + 1;
    return B.send(sock, msg, sender,
        `👛 *Balance* — @${key}\n` +
        `🪙 Coins: *${u.coins}*\n` +
        `✨ XP: *${u.xp}* (Level ${level})\n` +
        `🎁 Daily (100 coins): ${waitText(u.lastDaily + 24 * 3600000 - now)}\n` +
        `💼 Work: ${waitText(u.lastWork + 3600000 - now)}\n\n` +
        `To earn more, use .daily and .work.`);
});
