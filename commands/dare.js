// dare.js — .dare [@mention]
// Safe, harmless, funny dares only. Nothing dangerous, illegal,
// humiliating, or involving money/personal info.
const B = require("../utils/bigPack");

const DARES = [
    "Sing one line of your favourite song in a voice note 🎤",
    "Say one nice thing to everyone in the group, without stopping 💖",
    "Send a photo of your funniest selfie pose (only if you are comfortable) 📸",
    "Write 'meow' at the end of every message for 1 minute 🐱",
    "Write your name backwards, 3 times without a mistake 🔤",
    "Give a friend a compliment and watch their reaction 😊",
    "Send a photo of your tea/coffee today ☕",
    "Do 10 push-ups and send 'done' 💪 (as many as you can)",
    "Tell a short joke that makes you laugh yourself 😂",
    "Tell the story of your phone wallpaper — why did you choose it? 📱",
    "Use only emojis in your next 5 messages 😄👍🔥",
    "Name your favourite childhood cartoon and do its voice in a voice note 📺",
    "Write a short poem for a member of the group ✍️",
    "Close your eyes for one minute and imagine your favourite place, then tell us what you saw 🌅",
    "Send the emoji you use the most in chat 😅",
    "Say thank you to a friend for some past help 🤲",
    "Share the recipe for your favourite dish in 3 lines 🍳",
    "Say 'Hello, everyone!' loudly in a voice note 🎙️",
    "Compare your height to something funny, like 'I am as tall as 3 pillows' 😂",
    "Help someone today and tell the group what you did ❤️",
];

function labelOf(msg, args) {
    const mentions = (typeof B.mentionsOf === "function" ? B.mentionsOf(msg) : []) || [];
    if (mentions.length) {
        const jid = String(mentions[0]);
        return { label: "@" + jid.split("@")[0].split(":")[0], mentions: [jid] };
    }
    const name = (args || []).join(" ").replace(/\s+/g, " ").trim().slice(0, 40);
    return { label: name || "friend", mentions: [] };
}

module.exports = B.safe(
    "dare",
    "Safe funny dare. Usage: .dare [@mention]",
    async (sock, msg, sender, args) => {
        const { label, mentions } = labelOf(msg, args);
        const text = `😈 *Dare*\n\n${label}, your dare is:\n\n${B.pick(DARES)}\n\n_If you have the courage, do it and show us!_ 🔥`;
        if (mentions.length) return sock.sendMessage(sender, { text, mentions }, { quoted: msg });
        return B.send(sock, msg, sender, text);
    }
);
