// .define — English word meaning (dictionaryapi.dev, free, no key).
// Usage: .define <word>   Example: .define serendipity
const B = require("../utils/bigPack");

function formatEntry(data) {
    const entry = Array.isArray(data) ? data[0] : null;
    if (!entry) return null;
    const lines = [`📖 *${entry.word}*`];
    const phonetic = entry.phonetic ||
        ((entry.phonetics || []).find(p => p.text) || {}).text;
    if (phonetic) lines.push(phonetic);
    let shown = 0;
    for (const meaning of (entry.meanings || []).slice(0, 3)) {
        lines.push(`\n_${meaning.partOfSpeech}_`);
        for (const def of (meaning.definitions || []).slice(0, 2)) {
            shown++;
            lines.push(`${shown}. ${def.definition}`);
            if (def.example) lines.push(`   e.g. "${def.example}"`);
        }
        const syn = (meaning.synonyms || []).slice(0, 5);
        if (syn.length) lines.push(`Synonyms: ${syn.join(", ")}`);
    }
    return shown ? lines.join("\n") : null;
}

module.exports = B.safe("define", "Word meaning. Usage: .define <word>", async (sock, msg, sender, args) => {
    if (!args.length) {
        return B.send(sock, msg, sender, "Usage: .define <word>\nExample: .define courage");
    }
    const word = args.join(" ").trim().toLowerCase().replace(/[^a-z\s'-]/g, "").trim();
    if (!word) return B.send(sock, msg, sender, "❌ Please write a valid English word, friend. Example: .define courage");
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    let data;
    try {
        data = await B.fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    } catch (e) {
        if (/HTTP 404/.test(e.message)) {
            return B.send(sock, msg, sender, `❌ "${word}" was not found in the dictionary, friend — please check the spelling.`);
        }
        return B.send(sock, msg, sender, "❌ The dictionary is not responding right now — please try again in a little while.");
    }
    const text = formatEntry(data);
    return B.send(sock, msg, sender, text || `❌ No definition found for "${word}", friend.`);
});
module.exports.formatEntry = formatEntry;
