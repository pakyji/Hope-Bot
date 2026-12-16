// .rps — Rock Paper Scissors vs the bot, with persistent score/streak.
// Usage: .rps rock|paper|scissors (✊|✋|✌️) | .rps score|reset
const B = require("../utils/bigPack");

const MOVES = {
    rock: { emoji: "✊", label: "Rock", beats: "scissors" },
    paper: { emoji: "✋", label: "Paper", beats: "rock" },
    scissors: { emoji: "✌️", label: "Scissors", beats: "paper" },
};
const ALIASES = {
    rock: "rock", pathar: "rock", patthar: "rock", stone: "rock", "✊": "rock", r: "rock",
    paper: "paper", kaghaz: "paper", kagaz: "paper", "✋": "paper", "🖐️": "paper", p: "paper",
    scissors: "scissors", scissor: "scissors", qainchi: "scissors", kainchi: "scissors", "✌️": "scissors", "✌": "scissors", s: "scissors",
};

function slot(msg, sender) {
    const g = B.bucket("games");
    const k = `${sender}:${B.userKey(msg, sender)}`;
    if (!g[k]) g[k] = {};
    return g[k];
}
function scoreText(st) {
    return `🏆 You ${st.wins} — 🤖 Bot ${st.losses} — 🤝 Draw ${st.draws}` +
        (st.streak > 1 ? `\n🔥 Win streak: ${st.streak} (best ${st.best})` : st.best > 1 ? `\n🔥 Best streak: ${st.best}` : "");
}

module.exports = B.safe("rps", "Rock Paper Scissors vs bot. Usage: .rps rock|paper|scissors", async (sock, msg, sender, args) => {
    const s = slot(msg, sender);
    if (!s.rps) s.rps = { wins: 0, losses: 0, draws: 0, streak: 0, best: 0 };
    const st = s.rps;
    const a0 = String(args[0] || "").toLowerCase();

    if (a0 === "score" || a0 === "stats") {
        return B.send(sock, msg, sender, `✊✋✌️ *RPS score*\n${scoreText(st)}`);
    }
    if (a0 === "reset") {
        s.rps = { wins: 0, losses: 0, draws: 0, streak: 0, best: 0 };
        B.saveState();
        return B.send(sock, msg, sender, "🔄 RPS score reset. Play: *.rps rock*");
    }
    const mine = ALIASES[a0];
    if (!mine) {
        return B.send(sock, msg, sender,
            "✊✋✌️ *Rock Paper Scissors*\nPlay: *.rps rock* • *.rps paper* • *.rps scissors*\n\n" + scoreText(st));
    }
    const bot = B.pick(Object.keys(MOVES));
    let verdict;
    if (mine === bot) { st.draws++; verdict = "🤝 *Draw!* Both chose the same."; }
    else if (MOVES[mine].beats === bot) {
        st.wins++; st.streak++; st.best = Math.max(st.best, st.streak);
        verdict = `🎉 *You win!* ${MOVES[mine].label} beats ${MOVES[bot].label}.`;
    } else {
        st.losses++; st.streak = 0;
        verdict = `🤖 *The bot wins!* ${MOVES[bot].label} beats ${MOVES[mine].label}.`;
    }
    B.saveState();
    return B.send(sock, msg, sender,
        `${MOVES[mine].emoji} You: *${MOVES[mine].label}*  vs  🤖 Bot: *${MOVES[bot].label}* ${MOVES[bot].emoji}\n\n${verdict}\n${scoreText(st)}\n\nAgain: *.rps rock*`);
});
