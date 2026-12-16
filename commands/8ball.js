// 8ball.js — .8ball <question>
// Magic 8-ball, just for fun.
const B = require("../utils/bigPack");

const ANSWERS = [
    "Absolutely yes ✅",
    "For sure, it will happen 🌟",
    "The signs point to yes 👍",
    "Certainly, without a doubt ✨",
    "In my opinion, yes 😊",
    "Very likely 🚀",
    "Yes, but it will take some effort 💪",
    "The answer is hazy, ask again 🌫️",
    "Hard to say right now 🤔",
    "Try again a little later ⏳",
    "Your heart says yes, your mind says be patient ❤️",
    "Maybe... fate is playing with you 🎲",
    "Possible, but don't get your hopes up too high 🙂",
    "No, not this time ❌",
    "The signs point to no 👎",
    "It's very unlikely, friend 😅",
    "In my opinion, no 🙅",
    "Forget it, make another plan 📝",
    "The chance is small, but not zero 🍀",
    "Only God knows best, keep praying 🤲",
];

module.exports = B.safe(
    "8ball",
    "Magic 8-ball. Usage: .8ball <question>",
    async (sock, msg, sender, args) => {
        const q = (args || []).join(" ").replace(/\s+/g, " ").trim();
        if (!q) {
            return B.send(sock, msg, sender, "🎱 Usage: .8ball <question>\nExample: .8ball Will today be a good day for me?");
        }
        return B.send(
            sock, msg, sender,
            `🎱 *Magic 8-Ball*\n\n❓ ${q.slice(0, 200)}\n\n🔮 ${B.pick(ANSWERS)}\n\n_Just for fun, friend — the decision is yours_ 😄`
        );
    }
);
