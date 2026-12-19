// truth.js — .truth [@mention]
// Friendly truth question. No personal/sensitive/embarrassing prompts.
const B = require("../utils/bigPack");

const QUESTIONS = [
    "What was the most fun day of your life, and why? 😄",
    "If you could go anywhere for one day, where would you go? ✈️",
    "What's your favourite food that you can never say no to? 🍔",
    "Which childhood memory still makes you laugh today? 🧒",
    "If you could have one superpower, which would you choose? 🦸",
    "When was the last time you laughed from the heart, and what about? 😂",
    "What is your biggest wish that you want to come true? 🌟",
    "Which film or song can you watch/listen to again and again? 🎬",
    "If you won the lottery, what's the first thing you'd do? 💰",
    "Who is your best friend, and what's the best thing about them? 🤝",
    "Which habit do you want to change? 🌱",
    "What brings you the most peace? 🌙",
    "If you could meet one famous person, who would it be? ⭐",
    "Have you ever tried a strange food? What was it like? 🍽️",
    "What is your dream job? 💼",
    "Which place do you definitely want to visit again? 🗺️",
    "Whose messages make you laugh the most in this group? 😆",
    "If you had to spend a day without your phone, what would you do? 📱",
    "What has been the biggest lesson of your life? 📖",
    "Which song instantly fixes your mood when you hear it? 🎵",
];

function labelOf(msg, args) {
    const mentions = (typeof B.mentionsOf === "function" ? B.mentionsOf(msg) : []) || [];
    if (mentions.length) {
        const jid = String(mentions[0]);
        return { label: `@${jid.split("@")[0].split(":")[0]}`, mentions: [jid] };
    }
    const name = (args || []).join(" ").replace(/\s+/g, " ").trim().slice(0, 40);
    return { label: name || "friend", mentions: [] };
}

module.exports = B.safe(
    "truth",
    "Truth question. Usage: .truth [@mention]",
    async (sock, msg, sender, args) => {
        const { label, mentions } = labelOf(msg, args);
        const text = `🤔 *Truth*\n\n${label}, tell us the truth:\n\n${B.pick(QUESTIONS)}`;
        if (mentions.length) return sock.sendMessage(sender, { text, mentions }, { quoted: msg });
        return B.send(sock, msg, sender, text);
    }
);
