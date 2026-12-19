// .poll — Create a WhatsApp poll (single choice).
// Usage: .poll Question | option 1 | option 2 [| option 3 ... up to 12]
const B = require("../utils/bigPack");

const MAX_OPTIONS = 12;
const MAX_QUESTION = 255;
const MAX_OPTION = 100;
const USAGE = "🗳️ Usage: .poll Question | option 1 | option 2\nExample: .poll Tea or coffee? | Tea | Coffee | Neither";

module.exports = B.safe("poll", "Create a poll. Usage: .poll Question | option1 | option2", async (sock, msg, sender, args) => {
    const raw = (args || []).join(" ").trim();
    if (!raw) return B.send(sock, msg, sender, USAGE);

    const parts = raw.split("|").map((p) => p.trim());
    const name = parts[0];
    const values = parts.slice(1).filter(Boolean);

    if (!name) return B.send(sock, msg, sender, `❌ The poll question is empty, friend.\n${USAGE}`);
    if (name.length > MAX_QUESTION) {
        return B.send(sock, msg, sender, `❌ The question is too long, friend (max ${MAX_QUESTION} characters).`);
    }
    if (values.length < 2) {
        return B.send(sock, msg, sender, `❌ A poll needs at least 2 options, friend.\n${USAGE}`);
    }
    if (values.length > MAX_OPTIONS) {
        return B.send(sock, msg, sender, `❌ A poll can have at most ${MAX_OPTIONS} options, friend (you gave ${values.length}).`);
    }
    const tooLong = values.find((v) => v.length > MAX_OPTION);
    if (tooLong) {
        return B.send(sock, msg, sender, `❌ One option is too long, friend (max ${MAX_OPTION} characters): "${tooLong.slice(0, 40)}…"`);
    }
    const seen = new Set();
    for (const v of values) {
        const k = v.toLowerCase();
        if (seen.has(k)) return B.send(sock, msg, sender, `❌ Duplicate option, friend: "${v}". Keep every option different.`);
        seen.add(k);
    }

    try {
        return await sock.sendMessage(sender, { poll: { name, values, selectableCount: 1 } }, { quoted: msg });
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ Could not create the poll, friend. Please try again.");
    }
});
