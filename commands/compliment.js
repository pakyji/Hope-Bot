// compliment.js — .compliment [@mention|name|topic]
// No topic / mention only = instant local compliment.
// With a name/topic = AI compliment, local fallback if AI is down.
const B = require("../utils/bigPack");

const LINES = [
    "your smile fixes the whole group\'s mood 😊",
    "whatever you take on, your heartfelt hard work shows in it 💪",
    "listening to you makes me think: this is what a friend should be 🤝",
    "you have a calmness that brings peace to every gathering 🌙",
    "your thinking is clear, and your intentions are even clearer ✨",
    "you make everyone laugh even in hard times — that is amazing 😄",
    "your loyalty and friendship are both an example to follow ❤️",
    "you are never afraid to learn, and that is why you keep moving forward 🚀",
    "your energy charges up everyone around you too ⚡",
    "you find happiness in the smallest things — a beautiful habit 🌸",
    "you are easy to trust, because you always keep your word 🤲",
    "your hard work will surely pay off one day, God willing 🌟",
    "you are the light that keeps this group chat alive 💡",
    "your style is simple, but its impact runs deep 😎",
    "you are happy in other people\'s happiness — you have a truly big heart 💖",
    "only the lucky ones get a friend like you 🍀",
];

function targetOf(msg, args) {
    const mentions = (typeof B.mentionsOf === "function" ? B.mentionsOf(msg) : []) || [];
    const raw = (args || []).join(" ").replace(/\s+/g, " ").trim();
    if (mentions.length) {
        const jid = String(mentions[0]);
        const rest = raw.replace(/@\d+/g, "").trim();
        return { label: "@" + jid.split("@")[0].split(":")[0], mentions: [jid], topic: rest };
    }
    return { label: raw.slice(0, 60) || "friend", mentions: [], topic: raw };
}

module.exports = B.safe(
    "compliment",
    "Sweet compliment (AI with topic, local otherwise). Usage: .compliment [@mention|name|topic]",
    async (sock, msg, sender, args) => {
        const { label, mentions, topic } = targetOf(msg, args);
        const local = () => `💖 *Compliment*\n\n${label}, ${B.pick(LINES)}`;

        // AI only when a real name/topic was given (not a bare mention).
        if (topic && typeof B.ai === "function") {
            const r = await B.ai(
                `Write one short, warm, sincere compliment (2-3 lines max) for: "${topic.slice(0, 200)}". ` +
                `Address them as "${label}". English only, like a friendly WhatsApp group. ` +
                `No exaggeration, nothing londonntic or inappropriate, no disallowed content. ` +
                `Start with "💖 *Compliment*" on its own line.`,
                "You are Hope Bot, a friendly WhatsApp assistant. Kind compliments only, concise."
            ).catch(() => null);
            if (r && String(r).trim()) {
                const text = String(r).trim().slice(0, 1000);
                if (mentions.length) return sock.sendMessage(sender, { text, mentions }, { quoted: msg });
                return B.send(sock, msg, sender, text);
            }
            // AI down -> local fallback below.
        }

        if (mentions.length) {
            return sock.sendMessage(sender, { text: local(), mentions }, { quoted: msg });
        }
        return B.send(sock, msg, sender, local());
    }
);
