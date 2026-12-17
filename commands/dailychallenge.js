// .dailychallenge — one date-seeded challenge per day (same for everyone that
// day, UTC date), 3 attempts per user, streak tracking.
// Usage: .dailychallenge | .dailychallenge <answer> | .dailychallenge hint|score
const B = require("../utils/bigPack");

// Riddle / knowledge pool. Math + scramble challenges are generated from the
// same daily seed, so the pick is deterministic for the date.
const RIDDLES = [
    { q: "I am always coming, but I never arrive. What am I?", a: ["tomorrow"], hint: "It is related to time — the day after today." },
    { q: "The more of them you take, the more you leave behind. What are they?", a: ["footsteps", "steps", "footstep"], hint: "You make them when you walk." },
    { q: "I have cities but no houses, forests but no trees, and rivers without water. What am I?", a: ["map"], hint: "It is drawn on paper and shows you the way." },
    { q: "What has to be broken before you can use it?", a: ["egg"], hint: "You eat it at breakfast." },
    { q: "What is the capital of France?", a: ["paris"], hint: "The Colosseum is there." },
    { q: "What is the largest ocean in the world?", a: ["pacific", "pacific ocean"], hint: "It lies between Asia and America." },
    { q: "How many weeks are there in a year?", a: ["52"], hint: "Divide 365 by 7." },
    { q: "What is the chemical formula of water?", a: ["h2o"], hint: "Hydrogen 2, Oxygen 1." },
    { q: "How many balls are there in one over in cricket?", a: ["6", "six"], hint: "One more than the fingers on one hand." },
    { q: "In which direction does the sun rise?", a: ["east"], hint: "The opposite of west." },
    { q: "I have a neck but no head. What am I?", a: ["bottle"], hint: "You drink water from it." },
    { q: "Which month has 28 days?", a: ["all", "every month", "all months"], hint: "It is a trick question, friend 😄" },
];
const SCRAMBLE = ["rainbow", "dubai", "cricket", "whatsapp", "biryani", "elephant", "computer", "football", "chocolate", "istanbul", "penguin", "keyboard"];

function slot(msg, sender) {
    const g = B.bucket("games");
    const k = `${sender}:${B.userKey(msg, sender)}`;
    if (!g[k]) g[k] = {};
    return g[k];
}
// UTC calendar date, e.g. "2026-12-16" — the challenge rolls over at
// local midnight for the user, not UTC.
function todayLondon() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TIMEZONE || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
function mulberry32(seed) {
    let a = seed;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
// Deterministic for the date: every user, every chat, same challenge.
function challengeFor(dateStr) {
    const rnd = mulberry32(hashSeed("dailychallenge:" + dateStr));
    const type = Math.floor(rnd() * 3); // 0 riddle, 1 math, 2 scramble
    if (type === 1) {
        const a = 12 + Math.floor(rnd() * 88);          // 12–99
        const b = 3 + Math.floor(rnd() * 27);           // 3–29
        const c = 2 + Math.floor(rnd() * 48);           // 2–49
        const ans = a * b + c;
        return {
            type: "🧮 Math",
            q: `(${a} × ${b}) + ${c} = ?`,
            answers: [String(ans)],
            hint: `First ${a} × ${b} = ${a * b}, then + ${c}.`,
            reveal: String(ans),
        };
    }
    if (type === 2) {
        const word = SCRAMBLE[Math.floor(rnd() * SCRAMBLE.length)];
        const letters = word.split("");
        for (let i = letters.length - 1; i > 0; i--) {
            const j = Math.floor(rnd() * (i + 1));
            [letters[i], letters[j]] = [letters[j], letters[i]];
        }
        let scrambled = letters.join("");
        if (scrambled === word) scrambled = word.split("").reverse().join("");
        return {
            type: "🔤 Word Scramble",
            q: `Put these letters in the correct order: *${scrambled.toUpperCase()}*`,
            answers: [word],
            hint: `The word starts with "${word[0].toUpperCase()}" and has ${word.length} letters.`,
            reveal: word.toUpperCase(),
        };
    }
    const r = RIDDLES[Math.floor(rnd() * RIDDLES.length)];
    return { type: "🧩 Riddle / Question", q: r.q, answers: r.a, hint: r.hint, reveal: r.a[0] };
}
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function prevDay(dateStr) {
    const d = new Date(dateStr + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

module.exports = B.safe("dailychallenge", "Daily challenge (new every day). Usage: .dailychallenge, then .dailychallenge <answer>", async (sock, msg, sender, args) => {
    const s = slot(msg, sender);
    if (!s.daily) s.daily = { date: null, attempts: 0, done: false, streak: 0, best: 0, lastDone: null, totalDone: 0 };
    const d = s.daily;
    const today = todayLondon();
    if (d.date !== today) {
        d.date = today; d.attempts = 0; d.done = false;
        if (d.lastDone !== prevDay(today)) d.streak = 0; // missed a day: streak broken
        B.saveState();
    }
    const ch = challengeFor(today);
    const arg = args.join(" ").trim();
    const low = arg.toLowerCase();
    const header = `📅 *Daily Challenge* — ${today}\n${ch.type}`;

    if (low === "score" || low === "stats") {
        return B.send(sock, msg, sender, `📅 *Daily Challenge score*\n✅ Completed: ${d.totalDone} days\n🔥 Streak: ${d.streak} days (best ${d.best})` +
            (d.done ? "\nToday\'s challenge is done ✅" : "\nToday\'s challenge is still pending — *.dailychallenge*"));
    }
    if (low === "hint") {
        if (d.done) return B.send(sock, msg, sender, "Today\'s challenge is already complete ✅ A new one will come tomorrow.");
        return B.send(sock, msg, sender, `${header}\n\n${ch.q}\n\n💡 Hint: ${ch.hint}\nAnswer: *.dailychallenge <answer>*`);
    }
    if (!arg) {
        if (d.done) return B.send(sock, msg, sender, `${header}\n\n✅ You have already completed today\'s challenge!\n🔥 Streak: ${d.streak} days\nA new challenge will come tomorrow, friend.`);
        if (d.attempts >= 3) return B.send(sock, msg, sender, `${header}\n\n${ch.q}\n\n💀 Today\'s 3 attempts are used up. The correct answer was: *${ch.reveal}*\nTry again tomorrow, friend.`);
        return B.send(sock, msg, sender, `${header}\n\n${ch.q}\n\nAttempts left: *${3 - d.attempts}/3*\nAnswer with: *.dailychallenge <answer>*\nNeed a hint: *.dailychallenge hint*`);
    }
    if (d.done) return B.send(sock, msg, sender, "✅ Today\'s challenge is already complete. A new one will come tomorrow, friend.");
    if (d.attempts >= 3) return B.send(sock, msg, sender, `💀 Today\'s attempts are used up. The correct answer was: *${ch.reveal}*\nTry again tomorrow.`);

    d.attempts++;
    const right = ch.answers.some((a) => norm(a) === norm(arg));
    if (right) {
        d.done = true;
        d.totalDone++;
        d.streak = d.lastDone === prevDay(today) ? d.streak + 1 : 1;
        d.lastDone = today;
        d.best = Math.max(d.best, d.streak);
        B.saveState();
        return B.send(sock, msg, sender, `🎉 *Daily Challenge complete!* Correct answer: *${ch.reveal}*\n🔥 Streak: ${d.streak} days (best ${d.best}) • Total: ${d.totalDone} days\nYou will get a new challenge tomorrow, friend 📅`);
    }
    B.saveState();
    if (d.attempts >= 3) {
        return B.send(sock, msg, sender, `❌ Wrong! No attempts left.\nThe correct answer was: *${ch.reveal}*\nTry again tomorrow, friend — your streak has been reset.`);
    }
    return B.send(sock, msg, sender, `❌ Wrong answer, friend. Attempts left: *${3 - d.attempts}*\nHint: *.dailychallenge hint*`);
});

// Exposed for local mock tests only; the loader only uses name/description/execute.
module.exports._challengeFor = challengeFor;
module.exports._todayLondon = todayLondon;
