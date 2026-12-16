// .leaderboard — top 10 of this chat by XP. Usage: .leaderboard [coins]
//   .leaderboard        -> this chat's XP top 10
//   .leaderboard coins  -> global richest (eco coins) top 10
const B = require("../utils/bigPack");

const MEDALS = ["🥇", "🥈", "🥉"];

module.exports = B.safe("leaderboard", "Top 10 XP in this chat (or .leaderboard coins). Usage: .leaderboard [coins]", async (sock, msg, sender, args) => {
    const mode = String((args && args[0]) || "").toLowerCase();
    if (["coins", "coin", "eco", "rich", "ameer"].includes(mode)) {
        const top = Object.entries(B.bucket("eco"))
            .map(([k, v]) => [k, (v && +v.coins) || 0, (v && +v.xp) || 0])
            .filter(([, c]) => c > 0)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);
        if (!top.length) return B.send(sock, msg, sender, "🪙 Nobody has any coins yet. Earn some with .daily and .work!");
        const lines = top.map(([k, c, xp], i) =>
            `${MEDALS[i] || `${i + 1}.`} @${k} — *${c} coins* (Level ${Math.floor(xp / 100) + 1})`);
        return B.send(sock, msg, sender, `🪙 *Richest — Top ${top.length}*\n\n${lines.join("\n")}\n\nFor the chat XP list, just type .leaderboard.`);
    }
    const chat = B.bucket("xp")[sender] || {};
    const top = Object.entries(chat)
        .map(([k, v]) => [k, +v || 0])
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);
    if (!top.length) {
        return B.send(sock, msg, sender,
            "🏆 The XP list for this chat is empty for now.\nChat in the group to earn XP — then the leaderboard will build up.\nCoins list: .leaderboard coins");
    }
    const me = B.userKey(msg, sender);
    const lines = top.map(([k, xp], i) =>
        `${MEDALS[i] || `${i + 1}.`} @${k} — *${xp} XP* (Level ${Math.floor(xp / 100) + 1})${k === me ? " ⬅️ you" : ""}`);
    return B.send(sock, msg, sender,
        `🏆 *Leaderboard — Top ${top.length} (XP in this chat)*\n\n${lines.join("\n")}\n\nYour position: .rank | Richest list: .leaderboard coins`);
});
