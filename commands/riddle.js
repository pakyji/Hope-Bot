// .riddle — random riddle (riddles-api, local fallback). Answer folded below.
const B = require("../utils/bigPack");

const FALLBACK = [
    ["I speak without a mouth and hear without ears. I have no body, but I come alive with wind. What am I?", "An echo"],
    ["The more of me you take, the more you leave behind. What am I?", "Footsteps"],
    ["What has keys but can't open a single lock?", "A piano"],
    ["What gets wetter the more it dries?", "A towel"],
    ["I have cities, but no houses. I have mountains, but no trees. I have water, but no fish. What am I?", "A map"],
    ["What can you catch, but never throw?", "A cold"],
    ["What has a head and a tail, but no body?", "A coin"],
    ["The person who makes me has no need of me. The person who buys me has no use for me. What am I?", "A coffin"],
    ["What runs but never walks, has a mouth but never talks, has a bed but never sleeps?", "A river"],
    ["What belongs to you, but everyone else uses it more than you do?", "Your name"],
    ["I am always in front of you but can't be seen. What am I?", "The future"],
    ["What has many needles but never sews?", "A Christmas tree (or a porcupine)"],
    ["What can fill a room without taking up any space?", "Light"],
    ["What goes up but never comes down?", "Your age"],
    ["What has hands but can't clap?", "A clock"],
];

module.exports = B.safe("riddle", "Random riddle. Usage: .riddle", async (sock, msg, sender) => {
    let riddle, answer;
    try {
        const r = await B.fetchJson("https://riddles-api.vercel.app/random");
        riddle = r && r.riddle; answer = r && r.answer;
        if (!riddle || !answer) throw new Error("bad riddle payload");
    } catch (_e) {
        [riddle, answer] = B.pick(FALLBACK);
    }
    const fold = "\n".repeat(12);
    await B.send(sock, msg, sender,
        `🤔 *Riddle*\n\n${String(riddle).trim()}\n\nThink, think... the answer is below 👇${fold}✅ Answer: *${String(answer).trim()}*`);
});
