// .quiz — OpenTDB multiple-choice question, then ".quiz <answer>" to answer.
// Usage: .quiz | .quiz A|B|C|D | .quiz <full answer text> | .quiz new | .quiz skip | .quiz score
const B = require("../utils/bigPack");

// Used only if OpenTDB is unreachable, so the command never dead-ends.
const FALLBACK = [
    { category: "General", difficulty: "easy", question: "Which planet is known as the Red Planet?", correct: "Mars", wrong: ["Venus", "Jupiter", "Saturn"] },
    { category: "General", difficulty: "easy", question: "What is the capital of France?", correct: "Paris", wrong: ["Berlin", "Madrid", "Lisbon"] },
    { category: "Science", difficulty: "easy", question: "What is the chemical symbol for water?", correct: "H2O", wrong: ["CO2", "O2", "NaCl"] },
    { category: "Geography", difficulty: "easy", question: "Which is the largest ocean on Earth?", correct: "Pacific Ocean", wrong: ["Atlantic Ocean", "Indian Ocean", "Arctic Ocean"] },
    { category: "General", difficulty: "medium", question: "How many sides does a hexagon have?", correct: "Six", wrong: ["Five", "Seven", "Eight"] },
];

function slot(msg, sender) {
    const g = B.bucket("games");
    const k = `${sender}:${B.userKey(msg, sender)}`;
    if (!g[k]) g[k] = {};
    return g[k];
}
function decode(s) {
    return String(s || "")
        .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">").replace(/&eacute;/g, "é").replace(/&amp;/g, "&");
}
const norm = (s) => decode(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function shuffle(a) {
    const x = [...a];
    for (let i = x.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [x[i], x[j]] = [x[j], x[i]];
    }
    return x;
}
function render(q) {
    const opts = q.options.map((o, i) => `${"ABCD"[i]}) ${o}`).join("\n");
    return `🧠 *QUIZ* (${q.category} • ${q.difficulty})\n\n${q.question}\n\n${opts}\n\nAnswer: *.quiz A* (or write the full answer)\nNew question: *.quiz new* • To skip: *.quiz skip*`;
}

module.exports = B.safe("quiz", "Quiz question (OpenTDB). Usage: .quiz, then .quiz <A-D/answer>", async (sock, msg, sender, args) => {
    const s = slot(msg, sender);
    if (!s.quizStats) s.quizStats = { asked: 0, correct: 0, streak: 0, best: 0 };
    const arg = args.join(" ").trim();
    const low = arg.toLowerCase();

    if (low === "score" || low === "stats") {
        const st = s.quizStats;
        return B.send(sock, msg, sender, `🧠 *Quiz score*\n✅ Correct: ${st.correct}/${st.asked}\n🔥 Streak: ${st.streak} (best ${st.best})`);
    }
    if ((low === "skip" || low === "giveup" || low === "stop") && s.quiz) {
        const ans = s.quiz.options[s.quiz.correctIndex];
        s.quiz = null; s.quizStats.streak = 0; B.saveState();
        return B.send(sock, msg, sender, `⏭️ Skipped. The correct answer was: *${ans}*\nNew question: *.quiz*`);
    }

    // Answer attempt: anything that is not a control word, while a question is open.
    if (arg && low !== "new" && low !== "start") {
        if (!s.quiz) return B.send(sock, msg, sender, "No question is open, friend. First write *.quiz*, then give your answer.");
        const q = s.quiz;
        let picked = -1;
        if (/^[a-d]$/i.test(arg)) picked = "abcd".indexOf(low);
        else if (/^[1-4]$/.test(arg)) picked = Number(arg) - 1;
        else picked = q.options.findIndex((o) => norm(o) === norm(arg));
        if (picked < 0) {
            return B.send(sock, msg, sender, `I did not understand that, friend 🤔\nAnswer with *A/B/C/D*, or write the full option text.\n\n${render(q)}`);
        }
        const right = picked === q.correctIndex;
        s.quiz = null;
        s.quizStats.asked++;
        if (right) {
            s.quizStats.correct++;
            s.quizStats.streak++;
            s.quizStats.best = Math.max(s.quizStats.best, s.quizStats.streak);
        } else s.quizStats.streak = 0;
        B.saveState();
        const st = s.quizStats;
        return B.send(sock, msg, sender, right
            ? `✅ *Exactly right!* 🎉\nAnswer: *${q.options[q.correctIndex]}*\nScore: ${st.correct}/${st.asked} • 🔥 Streak ${st.streak}\nNext question: *.quiz*`
            : `❌ *Wrong!* You chose: ${q.options[picked]}\nThe correct answer was: *${q.options[q.correctIndex]}*\nScore: ${st.correct}/${st.asked}\nNext question: *.quiz*`);
    }

    // New question (also re-shows the open one instead of silently replacing it).
    if (s.quiz && low !== "new") {
        return B.send(sock, msg, sender, `Answer this question first, friend 👇\n\n${render(s.quiz)}`);
    }
    let q = null, offline = false;
    try {
        const data = await B.fetchJson("https://opentdb.com/api.php?amount=1&type=multiple");
        const r = data && data.results && data.results[0];
        if (r && r.question && r.correct_answer && Array.isArray(r.incorrect_answers)) {
            q = {
                category: decode(r.category), difficulty: decode(r.difficulty || "easy"),
                question: decode(r.question), correct: decode(r.correct_answer),
                wrong: r.incorrect_answers.map(decode),
            };
        }
    } catch (_e) { /* fall through to local questions */ }
    if (!q) { q = B.pick(FALLBACK); offline = true; }
    const options = shuffle([q.correct, ...q.wrong]);
    s.quiz = {
        category: q.category, difficulty: q.difficulty, question: q.question,
        options, correctIndex: options.indexOf(q.correct), askedAt: Date.now(),
    };
    B.saveState();
    return B.send(sock, msg, sender, render(s.quiz) + (offline ? "\n\n_(OpenTDB is down, so this is an offline question)_" : ""));
});
