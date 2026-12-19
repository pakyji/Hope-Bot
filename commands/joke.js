// .joke [programming|general|knock-knock] — random joke (official-joke-api, local fallback).
const B = require("../utils/bigPack");

const FALLBACK = [
    ["Why don't scientists trust atoms?", "Because they make up everything!"],
    ["Why did the scarecrow win an award?", "Because he was outstanding in his field!"],
    ["What do you call a fish without eyes?", "A fsh!"],
    ["Why did the math book look so sad?", "Because it had too many problems."],
    ["What did one wall say to the other wall?", "I'll meet you at the corner!"],
    ["Why don't skeletons fight each other?", "They don't have the guts."],
    ["What do you call cheese that isn't yours?", "Nacho cheese!"],
    ["Why did the bicycle fall over?", "Because it was two-tired!"],
    ["How does a penguin build its house?", "Igloos it together!"],
    ["Why did the coffee file a police report?", "It got mugged!"],
    ["What did the ocean say to the beach?", "Nothing, it just waved."],
    ["Why do programmers prefer dark mode?", "Because light attracts bugs!"],
    ["How many programmers does it take to change a light bulb?", "None — that's a hardware problem."],
    ["Why did the developer go broke?", "Because he used up all his cache."],
    ["What is a computer's favourite snack?", "Microchips!"],
];

module.exports = B.safe("joke", "Random joke. Usage: .joke [programming|general|knock-knock]", async (sock, msg, sender, args) => {
    const type = String(args[0] || "").toLowerCase();
    let setup, punchline;
    try {
        if (["programming", "general", "knock-knock"].includes(type)) {
            const data = await B.fetchJson(`https://official-joke-api.appspot.com/jokes/${type}/random`);
            const j = Array.isArray(data) ? data[0] : data;
            setup = j && j.setup; punchline = j && j.punchline;
        } else {
            const j = await B.fetchJson("https://official-joke-api.appspot.com/random_joke");
            setup = j && j.setup; punchline = j && j.punchline;
        }
        if (!setup || !punchline) throw new Error("bad joke payload");
    } catch (_e) {
        [setup, punchline] = B.pick(FALLBACK);
    }
    await B.send(sock, msg, sender, `😂 *Joke*\n\n${setup}\n\n|| ${punchline} ||`);
});
