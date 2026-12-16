// .daily — claim 100 coins (+10 XP) once every 24h. Usage: .daily
const B = require("../utils/bigPack");

const DAY = 24 * 3600000;

function ecoUser(key) {
    const eco = B.bucket("eco");
    if (!eco[key] || typeof eco[key] !== "object") eco[key] = { coins: 0, xp: 0, lastDaily: 0, lastWork: 0 };
    const u = eco[key];
    u.coins = +u.coins || 0; u.xp = +u.xp || 0;
    u.lastDaily = +u.lastDaily || 0; u.lastWork = +u.lastWork || 0;
    return u;
}
function waitText(ms) {
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h ? `${h} hour${h === 1 ? "" : "s"} ${m} minute${m === 1 ? "" : "s"}` : `${Math.max(1, m)} minute${Math.max(1, m) === 1 ? "" : "s"}`;
}

module.exports = B.safe("daily", "Claim 100 daily coins. Usage: .daily", async (sock, msg, sender) => {
    const key = B.userKey(msg, sender);
    const u = ecoUser(key);
    const now = Date.now();
    const left = u.lastDaily + DAY - now;
    if (left > 0) {
        return B.send(sock, msg, sender,
            `⏳ @${key} you have already claimed today\'s daily, friend!\nYour next daily will be available in *${waitText(left)}*.\n🪙 Balance: *${u.coins} coins* — try .work in the meantime.`);
    }
    const oldLevel = Math.floor(u.xp / 100) + 1;
    u.coins += 100;
    u.xp += 10;
    u.lastDaily = now;
    B.saveState();
    const newLevel = Math.floor(u.xp / 100) + 1;
    return B.send(sock, msg, sender,
        `🎁 *Daily Reward* — @${key}\n` +
        `🪙 +100 coins | ✨ +10 XP\n` +
        `👛 Balance: *${u.coins} coins* | Level ${newLevel}` +
        (newLevel > oldLevel ? `\n🎉 *LEVEL UP!* Level ${oldLevel} → ${newLevel} 🔥` : "") +
        `\nCome back tomorrow to claim your daily again.`);
});
