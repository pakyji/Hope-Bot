// .fact — random interesting fact (uselessfacts, local fallback).
const B = require("../utils/bigPack");

const FALLBACK = [
    "Honey never spoils. Archaeologists have found 3,000-year-old honey in Egyptian tombs that is still edible.",
    "Octopuses have three hearts and blue blood.",
    "Bananas are berries, but strawberries are not — botanically speaking.",
    "There are more possible ways to shuffle a deck of cards than there are atoms on Earth.",
    "Wombat poop is cube-shaped.",
    "The Eiffel Tower grows about 15 cm taller in summer due to heat expanding the iron.",
    "Sea otters hold hands while sleeping so they don't drift apart.",
    "A day on Venus is longer than a year on Venus.",
    "Hot water can freeze faster than cold water — it's called the Mpemba effect.",
    "Your nose can remember around 50,000 different scents.",
    "Cows have best friends and get stressed when separated from them.",
    "The unicorn is the national animal of Scotland.",
    "Mantis shrimp can punch with the force of a bullet.",
    "There are more trees on Earth than stars in the Milky Way.",
    "Sound travels about 4.3 times faster in water than in air.",
];

module.exports = B.safe("fact", "Random interesting fact. Usage: .fact", async (sock, msg, sender) => {
    let text;
    try {
        const f = await B.fetchJson("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en");
        text = f && f.text;
        if (!text) throw new Error("bad fact payload");
    } catch (_e) {
        text = B.pick(FALLBACK);
    }
    await B.send(sock, msg, sender, `🧠 *Did you know?*\n\n${String(text).trim()}`);
});
