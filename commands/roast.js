// roast.js — .roast [@mention|name]
// Playful, friendly roast only. Curated local lines: never hateful,
// never about identity/appearance/health/family, no swear words.
const B = require("../utils/bigPack");

const LINES = [
    "your planning is so solid that the plan itself gets confused 😄",
    "you arrive on time... it's just your own time zone ⏰😂",
    "your battery is at 100%, only your motivation is stuck at 2% 🔋",
    "you're so chill that even the alarm asks your permission 😴",
    "your 'just 5 minutes' is the group's longest joke 😂",
    "you can make even Google Maps forget the way 🗺️",
    "your typing speed is fast, it's just the thinking that lags behind ⌨️😄",
    "you're so lucky that even in a coin toss, the coin lands on its edge 🪙",
    "your focus is amazing — one task started, ten notifications finished 📱",
    "you drink your tea so slowly that it goes cold and becomes your friend ☕",
    "in the race between your sleep and work, sleep always takes the gold medal 🏅😴",
    "you're so confident that even the wrong road looks straight with you 😎",
    "your 'definitely from tomorrow' is still tomorrow in the calendar 📅😂",
    "you disconnect more than Wi-Fi, yet you're still everyone's favorite 📶",
    "your memory is so fast that the password feels new every time 🔐😄",
    "you're the group member without whom the plan is incomplete, and with whom the plan runs late 😂",
    "you're so calm that noise slows down when it comes near you 🤫",
    "your laugh is so contagious that even the joke has to laugh 😆",
];

function targetOf(msg, args) {
    const mentions = (typeof B.mentionsOf === "function" ? B.mentionsOf(msg) : []) || [];
    if (mentions.length) {
        const jid = String(mentions[0]);
        return { label: `@${jid.split("@")[0].split(":")[0]}`, mentions: [jid] };
    }
    const name = (args || []).join(" ").replace(/\s+/g, " ").trim().slice(0, 40);
    return { label: name || "friend", mentions: [] };
}

module.exports = B.safe(
    "roast",
    "Playful friendly roast. Usage: .roast [@mention|name]",
    async (sock, msg, sender, args) => {
        const { label, mentions } = targetOf(msg, args);
        const text = `🔥 *Light roast*\n\n${label}, ${B.pick(LINES)}\n\n_Just a joke, friend — don't take it to heart_ ❤️`;
        if (mentions.length) {
            return sock.sendMessage(sender, { text, mentions }, { quoted: msg });
        }
        return B.send(sock, msg, sender, text);
    }
);
