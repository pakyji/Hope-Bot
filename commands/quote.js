// .quote — random inspirational quote (quotable -> zenquotes -> local fallback).
const B = require("../utils/bigPack");

const FALLBACK = [
    ["The best way to predict the future is to invent it.", "Alan Kay"],
    ["Whether you think you can or you think you can't, you're right.", "Henry Ford"],
    ["It always seems impossible until it's done.", "Nelson Mandela"],
    ["Success is not final, failure is not fatal: it is the courage to continue that counts.", "Winston Churchill"],
    ["The only way to do great work is to love what you do.", "Steve Jobs"],
    ["In the middle of difficulty lies opportunity.", "Albert Einstein"],
    ["What lies in our power to do, lies in our power not to do.", "Aristotle"],
    ["Happiness depends upon ourselves.", "Aristotle"],
    ["Turn your wounds into wisdom.", "Oprah Winfrey"],
    ["The future belongs to those who believe in the beauty of their dreams.", "Eleanor Roosevelt"],
    ["It is never too late to be what you might have been.", "George Eliot"],
    ["Do what you can, with what you have, where you are.", "Theodore Roosevelt"],
    ["I have not failed. I've just found 10,000 ways that won't work.", "Thomas Edison"],
    ["A year from now you may wish you had started today.", "Karen Lamb"],
];

module.exports = B.safe("quote", "Random inspirational quote. Usage: .quote", async (sock, msg, sender) => {
    let content, author;
    try {
        const q = await B.fetchJson("https://api.quotable.io/random");
        content = q && q.content; author = q && q.author;
        if (!content) throw new Error("bad quotable payload");
    } catch (_e1) {
        try {
            const data = await B.fetchJson("https://zenquotes.io/api/random");
            const q = Array.isArray(data) ? data[0] : data;
            content = q && q.q; author = q && q.a;
            if (!content) throw new Error("bad zenquotes payload");
        } catch (_e2) {
            [content, author] = B.pick(FALLBACK);
        }
    }
    await B.send(sock, msg, sender, `💭 *Quote of the moment*\n\n“${content}”\n\n— _${author || "Unknown"}_`);
});
