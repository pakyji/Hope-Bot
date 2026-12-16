// .rank — your rank in this chat by message XP (bucket "xp"). Usage: .rank [@user]
const B = require("../utils/bigPack");

function targetKey(msg, sender) {
    const m = B.mentionsOf(msg);
    if (m && m[0]) return String(m[0]).split("@")[0].split(":")[0];
    return B.userKey(msg, sender);
}

module.exports = B.safe("rank", "Your rank in this chat by XP. Usage: .rank [@user]", async (sock, msg, sender) => {
    const key = targetKey(msg, sender);
    const chat = B.bucket("xp")[sender] || {};
    const sorted = Object.entries(chat)
        .map(([k, v]) => [k, +v || 0])
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1]);
    if (!sorted.length) {
        return B.send(sock, msg, sender,
            "🏅 Nobody in this chat has any XP yet, friend.\nChat in the group to earn XP — then .rank and .leaderboard will work.");
    }
    const idx = sorted.findIndex(([k]) => k === key);
    if (idx === -1) {
        return B.send(sock, msg, sender,
            `🏅 @${key} is not on this chat's rank list yet.\nSend a few messages and your XP will start. Total ranked: *${sorted.length}*`);
    }
    const xp = sorted[idx][1];
    const level = Math.floor(xp / 100) + 1;
    const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "🏅";
    let gap = "";
    if (idx > 0) gap = `\n⬆️ You are *${sorted[idx - 1][1] - xp} XP* behind the person above you (@${sorted[idx - 1][0]}).`;
    else gap = "\n👑 You are No. 1 in this chat — king!";
    return B.send(sock, msg, sender,
        `${medal} *Rank Card* — @${key}\n` +
        `🏆 Rank: *#${idx + 1}* / ${sorted.length}\n` +
        `💬 Chat XP: *${xp}* (Level ${level})${gap}\n\n` +
        `Write .leaderboard for the full list.`);
});
