// .level — show economy level/XP (100 XP per level). Usage: .level [@user]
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
const TITLES = ["New Player 🌱", "Street Hero 😎", "Syndicate Member ⚔️", "King of the Chat 👑", "Legend 🔥", "Professor Level 🎓"];

module.exports = B.safe("level", "Show your level and XP. Usage: .level [@user]", async (sock, msg, sender) => {
    const key = targetKey(msg, sender);
    const u = ecoUser(key);
    const level = Math.floor(u.xp / 100) + 1;
    const into = u.xp % 100;
    const bar = "█".repeat(Math.floor(into / 10)) + "░".repeat(10 - Math.floor(into / 10));
    const title = TITLES[Math.min(TITLES.length - 1, Math.floor((level - 1) / 5))];
    const chatXp = (B.bucket("xp")[sender] || {})[key] || 0;
    return B.send(sock, msg, sender,
        `⭐ *Level Card* — @${key}\n` +
        `🏆 Level: *${level}* (${title})\n` +
        `✨ XP: *${u.xp}*  [${bar}] ${into}/100\n` +
        `⬆️ To next level: *${100 - into} XP* more\n` +
        `🪙 Coins: *${u.coins}*\n` +
        `💬 XP in this chat: *${chatXp}* (see .rank)\n\n` +
        `Use .daily and .work to earn XP.`);
});
