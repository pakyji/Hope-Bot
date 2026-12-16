// .work — random fun job, 20-80 coins (+5-15 XP), 1h cooldown. Usage: .work
const B = require("../utils/bigPack");

const HOUR = 3600000;
const JOBS = [
    "washed dishes at a tea stall ☕",
    "made a meme in the Hope Community group 😂",
    "drove a rickshaw and kept the passenger happy 🛺",
    "worked a shift on a big biryani pot 🍛",
    "worked at a mobile repair shop 📱",
    "umpired a cricket match 🏏",
    "played DJ at a wedding 🎧",
    "sold vegetables at the market 🥦",
    "worked as a waiter and earned a tip 🍽️",
    "washed cars until they shone 🚗",
    "delivered pizza on time 🍕",
    "baked a cake at the bakery 🎂",
    "completed a heist in GTA 🎮",
    "ran a tea stall and handled the rush 🫖",
    "worked as a photographer assistant 📸",
    "worked as a loader and earned wages 📦",
];

function ecoUser(key) {
    const eco = B.bucket("eco");
    if (!eco[key] || typeof eco[key] !== "object") eco[key] = { coins: 0, xp: 0, lastDaily: 0, lastWork: 0 };
    const u = eco[key];
    u.coins = +u.coins || 0; u.xp = +u.xp || 0;
    u.lastDaily = +u.lastDaily || 0; u.lastWork = +u.lastWork || 0;
    return u;
}

module.exports = B.safe("work", "Work a fun job for coins (1h cooldown). Usage: .work", async (sock, msg, sender) => {
    const key = B.userKey(msg, sender);
    const u = ecoUser(key);
    const now = Date.now();
    const left = u.lastWork + HOUR - now;
    if (left > 0) {
        const m = Math.ceil(left / 60000);
        return B.send(sock, msg, sender,
            `😴 @${key} you are tired, take a rest.\nNext job available in *${m} minute(s)*.\n🪙 Balance: *${u.coins} coins*`);
    }
    const job = JOBS[Math.floor(Math.random() * JOBS.length)];
    const coins = 20 + Math.floor(Math.random() * 61); // 20-80
    const xp = 5 + Math.floor(Math.random() * 11);     // 5-15
    const oldLevel = Math.floor(u.xp / 100) + 1;
    u.coins += coins;
    u.xp += xp;
    u.lastWork = now;
    B.saveState();
    const newLevel = Math.floor(u.xp / 100) + 1;
    return B.send(sock, msg, sender,
        `💼 @${key} ${job}\n` +
        `🪙 Earned: *+${coins} coins* | ✨ +${xp} XP\n` +
        `👛 Balance: *${u.coins} coins* | Level ${newLevel}` +
        (newLevel > oldLevel ? `\n🎉 *LEVEL UP!* Level ${oldLevel} → ${newLevel} 🔥` : "") +
        `\nYou can use .work again in 1 hour.`);
});
