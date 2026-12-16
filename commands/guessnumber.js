// .guessnumber — guess the secret number, with higher/lower + hot/cold hints.
// Usage: .guessnumber [start] [easy|normal|hard|<max>] | .guessnumber <number> | .guessnumber status|stop|score
const B = require("../utils/bigPack");

function slot(msg, sender) {
    const g = B.bucket("games");
    const k = `${sender}:${B.userKey(msg, sender)}`;
    if (!g[k]) g[k] = {};
    return g[k];
}
const LEVELS = { easy: { max: 50, tries: 6 }, normal: { max: 100, tries: 7 }, hard: { max: 500, tries: 9 } };

module.exports = B.safe("guessnumber", "Guess the number game. Usage: .guessnumber start, then .guessnumber <number>", async (sock, msg, sender, args) => {
    const s = slot(msg, sender);
    if (!s.guessStats) s.guessStats = { played: 0, won: 0, bestTries: null };
    const a0 = String(args[0] || "").toLowerCase();

    if (a0 === "score" || a0 === "stats") {
        const st = s.guessStats;
        return B.send(sock, msg, sender, `🎲 *Guess Number score*\n🏆 Won: ${st.won}/${st.played}` +
            (st.bestTries ? `\n⚡ Best: ${st.bestTries} tries` : ""));
    }
    if (a0 === "status") {
        if (!s.guess) return B.send(sock, msg, sender, "No game is running. Start one with *.guessnumber start*.");
        const g = s.guess;
        return B.send(sock, msg, sender, `🎲 Range *1–${g.max}* • Tries left: *${g.triesLeft}*\nGuesses so far: ${g.history.join(", ") || "—"}`);
    }
    if (a0 === "stop" || a0 === "giveup" || a0 === "quit") {
        if (!s.guess) return B.send(sock, msg, sender, "No game is running.");
        const secret = s.guess.secret;
        s.guess = null; B.saveState();
        return B.send(sock, msg, sender, `🏳️ Game given up. The number was: *${secret}*\nPlay again: *.guessnumber start*`);
    }

    const isGuess = /^-?\d+$/.test(a0) && s.guess && a0 !== "";
    if (!isGuess) {
        // Start a new game (bare .guessnumber, "start", a level, or a custom max
        // when no game is running — a bare number with a running game is a guess).
        if (s.guess && a0 !== "start" && a0 !== "new" && !LEVELS[a0]) {
            return B.send(sock, msg, sender, `A game is already running 🎲 Range *1–${s.guess.max}*, tries left *${s.guess.triesLeft}*.\nGuess a number: *.guessnumber <number>*\nNew game: *.guessnumber start*`);
        }
        let max = LEVELS.normal.max, tries = LEVELS.normal.tries;
        const opt = (a0 === "start" || a0 === "new") ? String(args[1] || "").toLowerCase() : a0;
        if (LEVELS[opt]) { max = LEVELS[opt].max; tries = LEVELS[opt].tries; }
        else if (/^\d+$/.test(opt)) {
            max = Math.min(10000, Math.max(10, Number(opt)));
            tries = Math.ceil(Math.log2(max)) + 2;
        }
        s.guess = { secret: 1 + Math.floor(Math.random() * max), max, triesLeft: tries, triesTotal: tries, history: [], startedAt: Date.now() };
        B.saveState();
        return B.send(sock, msg, sender, `🎲 *Guess the Number!*\nI am thinking of a number between *1–${max}*.\nYou have *${tries} tries*.\n\nMake a guess: *.guessnumber <number>*`);
    }

    const g = s.guess;
    const n = Number(a0);
    if (n < 1 || n > g.max) {
        return B.send(sock, msg, sender, `⚠️ The number must be between *1–${g.max}*. That try was not used up.`);
    }
    if (g.history.includes(n)) {
        return B.send(sock, msg, sender, `♻️ You already guessed *${n}*. That try was not used up — pick a new number.`);
    }
    g.history.push(n);
    g.triesLeft--;
    const used = g.triesTotal - g.triesLeft;

    if (n === g.secret) {
        s.guess = null;
        s.guessStats.played++; s.guessStats.won++;
        if (!s.guessStats.bestTries || used < s.guessStats.bestTries) s.guessStats.bestTries = used;
        B.saveState();
        return B.send(sock, msg, sender, `🎉 *BINGO!* The number was *${n}*!\nYou won in *${used}* ${used === 1 ? "try" : "tries"} 🏆\nScore: ${s.guessStats.won}/${s.guessStats.played} won\nPlay again: *.guessnumber start*`);
    }
    if (g.triesLeft <= 0) {
        const secret = g.secret;
        s.guess = null;
        s.guessStats.played++;
        B.saveState();
        return B.send(sock, msg, sender, `💀 *Out of tries!* The number was: *${secret}*\nYour guesses: ${g.history.join(", ")}\nTry again: *.guessnumber start*`);
    }
    B.saveState();
    const diff = Math.abs(n - g.secret);
    const heat = diff <= Math.max(2, g.max * 0.02) ? "🔥 Very hot! You are very close!"
        : diff <= g.max * 0.1 ? "♨️ Hot — you are getting close"
        : diff <= g.max * 0.25 ? "🌤️ Warm"
        : "🧊 Cold... you are far away";
    return B.send(sock, msg, sender, `${n < g.secret ? "⬆️ Go *higher* — the number is bigger than that" : "⬇️ Go *lower* — the number is smaller than that"}\n${heat}\nTries left: *${g.triesLeft}*`);
});
