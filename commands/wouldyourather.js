// wouldyourather.js — .wouldyourather [option A | option B]
// Random dilemma, or your own with "A | B" (or "A or B").
const B = require("../utils/bigPack");

const PAIRS = [
    ["Always drink tea", "Always drink coffee"],
    ["Live in the mountains", "Live by the sea"],
    ["Be able to fly", "Be able to breathe underwater"],
    ["Always be 10 minutes late", "Always arrive 20 minutes early"],
    ["One week without a phone", "One week without TV/internet"],
    ["Every meal is sweet", "Every meal is savoury"],
    ["Be rich but not famous", "Be famous but live an ordinary life"],
    ["Travel back in time", "Travel forward in time"],
    ["Always sing when you talk", "Always dance when you talk"],
    ["Get soaked in the rain", "Take a walk in the sunshine"],
    ["A big house in the city", "A small peaceful house in a village"],
    ["Speak every language", "Play every musical instrument"],
    ["Wake up early in the morning", "Stay up late at night"],
    ["Pizza every day", "Biryani every day"],
    ["A long drive with a friend", "A film night at home"],
    ["Always have to tell the truth", "Never be able to explain yourself"],
    ["Talk to animals", "Talk to trees"],
    ["A life without sweets", "A life without savoury food"],
    ["Visit a new country every year", "Visit the same favourite place every year"],
    ["Run very fast", "Jump very high"],
];

module.exports = B.safe(
    "wouldyourather",
    "Would you rather. Usage: .wouldyourather [A | B]",
    async (sock, msg, sender, args) => {
        const raw = (args || []).join(" ").replace(/\s+/g, " ").trim();
        let a, b;
        if (raw) {
            const parts = raw.includes("|")
                ? raw.split("|").map((s) => s.trim()).filter(Boolean)
                : raw.split(/\s+or\s+/i).map((s) => s.trim()).filter(Boolean);
            if (parts.length >= 2) {
                a = parts[0].slice(0, 120);
                b = parts.slice(1).join(" | ").slice(0, 120);
            }
        }
        if (!a || !b) [a, b] = B.pick(PAIRS);
        return B.send(
            sock, msg, sender,
            `🤷 *Would You Rather?*\n\n1️⃣ ${a}\n\n*OR*\n\n2️⃣ ${b}\n\n_Send your answer: 1 or 2, and tell us why!_ 😄`
        );
    }
);
