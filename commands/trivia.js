// .trivia [easy|medium|hard] — multiple-choice trivia (OpenTDB, local fallback).
// Answer is folded below blank lines (WhatsApp "read more") so players can guess first.
const B = require("../utils/bigPack");

const FALLBACK = [
    { q: "What is the capital of Australia?", a: "Canberra", wrong: ["Sydney", "Melbourne", "Perth"], cat: "Geography", diff: "medium" },
    { q: "Which planet is known as the Red Planet?", a: "Mars", wrong: ["Venus", "Jupiter", "Saturn"], cat: "Science", diff: "easy" },
    { q: "How many sides does a hexagon have?", a: "6", wrong: ["5", "7", "8"], cat: "Maths", diff: "easy" },
    { q: "Who painted the Mona Lisa?", a: "Leonardo da Vinci", wrong: ["Michelangelo", "Raphael", "Rembrandt"], cat: "Art", diff: "easy" },
    { q: "What is the largest ocean on Earth?", a: "Pacific Ocean", wrong: ["Atlantic Ocean", "Indian Ocean", "Arctic Ocean"], cat: "Geography", diff: "easy" },
    { q: "Which gas do plants absorb from the atmosphere?", a: "Carbon dioxide", wrong: ["Oxygen", "Nitrogen", "Hydrogen"], cat: "Science", diff: "easy" },
    { q: "In which year did humans first land on the Moon?", a: "1969", wrong: ["1959", "1975", "1981"], cat: "History", diff: "medium" },
    { q: "What is the chemical symbol for gold?", a: "Au", wrong: ["Ag", "Gd", "Go"], cat: "Science", diff: "medium" },
    { q: "Which country has the largest population?", a: "India", wrong: ["China", "USA", "Indonesia"], cat: "Geography", diff: "medium" },
    { q: "How many minutes are there in a full week?", a: "10,080", wrong: ["9,600", "10,800", "11,520"], cat: "Maths", diff: "hard" },
    { q: "What is the smallest prime number?", a: "2", wrong: ["0", "1", "3"], cat: "Maths", diff: "easy" },
    { q: "Which organ pumps blood through the human body?", a: "Heart", wrong: ["Liver", "Lung", "Kidney"], cat: "Science", diff: "easy" },
];

function decode(s) {
    return String(s || "")
        .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
        .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
}
function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

module.exports = B.safe("trivia", "Trivia question. Usage: .trivia [easy|medium|hard]", async (sock, msg, sender, args) => {
    const diff = String(args[0] || "").toLowerCase();
    let item;
    try {
        const url = "https://opentdb.com/api.php?amount=1&type=multiple" +
            (["easy", "medium", "hard"].includes(diff) ? `&difficulty=${diff}` : "");
        const data = await B.fetchJson(url);
        const r = data && data.results && data.results[0];
        if (!r || !r.question || !r.correct_answer) throw new Error("bad trivia payload");
        item = {
            q: decode(r.question), a: decode(r.correct_answer),
            wrong: (r.incorrect_answers || []).map(decode),
            cat: decode(r.category || "General"), diff: r.difficulty || diff || "any",
        };
    } catch (_e) {
        const pool = FALLBACK.filter((x) => !["easy", "medium", "hard"].includes(diff) || x.diff === diff);
        item = B.pick(pool.length ? pool : FALLBACK);
    }
    const options = shuffle([item.a, ...item.wrong]);
    const letters = ["A", "B", "C", "D", "E"];
    const lines = options.map((o, i) => `${letters[i]}. ${o}`).join("\n");
    const answerLetter = letters[options.indexOf(item.a)];
    const fold = "\n".repeat(12);
    await B.send(sock, msg, sender,
        `🎯 *Trivia* (${item.cat} • ${item.diff})\n\n${item.q}\n\n${lines}\n\nTake a guess, friend! The answer is hidden below 👇${fold}✅ Answer: *${answerLetter}. ${item.a}*`);
});
