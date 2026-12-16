// .hangman — guess the hidden word letter by letter (6 wrong = game over).
// Usage: .hangman [start] [category] | .hangman <letter> | .hangman <full word> | .hangman status|stop|score
const B = require("../utils/bigPack");

const WORDS = {
    animals: ["elephant", "giraffe", "penguin", "kangaroo", "octopus", "cheetah", "buffalo", "peacock", "squirrel", "crocodile"],
    food: ["biryani", "pizza", "burger", "samosa", "chocolate", "mango", "pancake", "kebab", "noodles", "sandwich"],
    cities: ["vienna", "karachi", "london", "tokyo", "paris", "dubai", "istanbul", "lahore", "madrid", "berlin"],
    tech: ["computer", "internet", "whatsapp", "keyboard", "battery", "software", "android", "laptop", "camera", "robot"],
    sports: ["cricket", "football", "tennis", "boxing", "hockey", "badminton", "swimming", "cycling", "wrestling", "volleyball"],
};
const STAGES = [
    "  +---+\n  |   |\n      |\n      |\n      |\n  =========",
    "  +---+\n  |   |\n  O   |\n      |\n      |\n  =========",
    "  +---+\n  |   |\n  O   |\n  |   |\n      |\n  =========",
    "  +---+\n  |   |\n  O   |\n /|   |\n      |\n  =========",
    "  +---+\n  |   |\n  O   |\n /|\\  |\n      |\n  =========",
    "  +---+\n  |   |\n  O   |\n /|\\  |\n /    |\n  =========",
    "  +---+\n  |   |\n  O   |\n /|\\  |\n / \\  |\n  =========",
];
const MAX_WRONG = 6;

function slot(msg, sender) {
    const g = B.bucket("games");
    const k = `${sender}:${B.userKey(msg, sender)}`;
    if (!g[k]) g[k] = {};
    return g[k];
}
function board(g) {
    const masked = g.word.split("").map((c) => (g.guessed.includes(c) ? c.toUpperCase() : "_")).join(" ");
    return "```\n" + STAGES[Math.min(g.wrong.length, MAX_WRONG)] + "\n```\n" +
        `📂 Category: *${g.category}*\n🔤 Word: *${masked}* (${g.word.length} letters)\n` +
        `❌ Wrong: ${g.wrong.map((c) => c.toUpperCase()).join(", ") || "—"} (${g.wrong.length}/${MAX_WRONG})\n` +
        `✅ Correct letters: ${g.guessed.filter((c) => g.word.includes(c)).map((c) => c.toUpperCase()).join(", ") || "—"}`;
}

module.exports = B.safe("hangman", "Hangman word game. Usage: .hangman, then .hangman <letter>", async (sock, msg, sender, args) => {
    const s = slot(msg, sender);
    if (!s.hangmanStats) s.hangmanStats = { played: 0, won: 0 };
    const a0 = String(args[0] || "").toLowerCase().replace(/[^a-z]/g, "");

    if (a0 === "score" || a0 === "stats") {
        const st = s.hangmanStats;
        return B.send(sock, msg, sender, `🪢 *Hangman score*\n🏆 Won: ${st.won}/${st.played}`);
    }
    if (a0 === "status") {
        if (!s.hangman) return B.send(sock, msg, sender, "No game is running. Start one with *.hangman*.");
        return B.send(sock, msg, sender, board(s.hangman) + "\n\nGuess a letter: *.hangman <letter>*");
    }
    if (a0 === "stop" || a0 === "giveup" || a0 === "quit") {
        if (!s.hangman) return B.send(sock, msg, sender, "No game is running.");
        const word = s.hangman.word;
        s.hangman = null; B.saveState();
        return B.send(sock, msg, sender, `🏳️ Game quit. The word was: *${word.toUpperCase()}*\nPlay again: *.hangman*`);
    }

    // Start: bare .hangman, "start"/"new" (+ optional category), or a category name.
    const startWords = ["", "start", "new"];
    if (startWords.includes(a0) || WORDS[a0]) {
        if (s.hangman && a0 === "") {
            return B.send(sock, msg, sender, board(s.hangman) + "\n\nGuess a letter: *.hangman <letter>*\nNew game: *.hangman start*");
        }
        const catArg = startWords.includes(a0) ? String(args[1] || "").toLowerCase() : a0;
        const category = WORDS[catArg] ? catArg : B.pick(Object.keys(WORDS));
        s.hangman = { word: B.pick(WORDS[category]), category, guessed: [], wrong: [], startedAt: Date.now() };
        B.saveState();
        return B.send(sock, msg, sender, `🪢 *HANGMAN started!* ${MAX_WRONG} wrong guesses and the game is over.\nCategories: ${Object.keys(WORDS).join(", ")}\n\n${board(s.hangman)}\n\nGuess a letter: *.hangman <letter>* (you can also guess the full word)`);
    }

    if (!s.hangman) return B.send(sock, msg, sender, "Start a game first: *.hangman*\nThen guess a letter: *.hangman a*");
    const g = s.hangman;

    // Whole-word guess.
    if (a0.length > 1) {
        if (a0 === g.word) {
            s.hangman = null; s.hangmanStats.played++; s.hangmanStats.won++; B.saveState();
            return B.send(sock, msg, sender, `🎉 *You got the word!* *${a0.toUpperCase()}* is exactly right 🏆\nScore: ${s.hangmanStats.won}/${s.hangmanStats.played} won\nPlay again: *.hangman*`);
        }
        g.wrong.push("✗" + a0);
        if (g.wrong.length >= MAX_WRONG) {
            const word = g.word;
            s.hangman = null; s.hangmanStats.played++; B.saveState();
            return B.send(sock, msg, sender, `💀 *Game over!* The word was: *${word.toUpperCase()}*\nPlay again: *.hangman*`);
        }
        B.saveState();
        return B.send(sock, msg, sender, `❌ *${a0.toUpperCase()}* is the wrong word. One chance lost.\n\n${board(g)}`);
    }

    // Single letter.
    const letter = a0;
    if (!letter) return B.send(sock, msg, sender, "Send a letter, for example: *.hangman a*");
    if (g.guessed.includes(letter) || g.wrong.includes(letter)) {
        return B.send(sock, msg, sender, `♻️ *${letter.toUpperCase()}* has already been tried.\n\n${board(g)}`);
    }
    g.guessed.push(letter);
    if (g.word.includes(letter)) {
        const done = g.word.split("").every((c) => g.guessed.includes(c));
        if (done) {
            const word = g.word;
            s.hangman = null; s.hangmanStats.played++; s.hangmanStats.won++; B.saveState();
            return B.send(sock, msg, sender, `🎉 *You won!* The word was: *${word.toUpperCase()}* 🏆\nScore: ${s.hangmanStats.won}/${s.hangmanStats.played} won\nPlay again: *.hangman*`);
        }
        B.saveState();
        return B.send(sock, msg, sender, `✅ *${letter.toUpperCase()}* is in the word!\n\n${board(g)}`);
    }
    g.wrong.push(letter);
    if (g.wrong.length >= MAX_WRONG) {
        const word = g.word;
        const finalBoard = board(g);
        s.hangman = null; s.hangmanStats.played++; B.saveState();
        return B.send(sock, msg, sender, `💀 *Game over!* The word was: *${word.toUpperCase()}*\n\n${finalBoard}\n\nPlay again: *.hangman*`);
    }
    B.saveState();
    return B.send(sock, msg, sender, `❌ *${letter.toUpperCase()}* is not in the word. ${MAX_WRONG - g.wrong.length} chances left.\n\n${board(g)}`);
});
