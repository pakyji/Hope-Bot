// .ship <name1> + <name2> | .ship @user1 @user2 | .ship @user (you + them)
// Deterministic love %: same pair (any order) always gives the same result.
const B = require("../utils/bigPack");

function normalize(s) {
    return String(s || "").toLowerCase().replace(/^@/, "").replace(/@s\.whatsapp\.net$/, "")
        .replace(/[^a-z0-9\u0600-\u06FF ]/gi, "").trim().replace(/\s+/g, " ");
}
// FNV-1a 32-bit over the sorted pair -> stable 0..100
function shipPercent(a, b) {
    const key = [normalize(a), normalize(b)].sort().join("❤");
    let h = 0x811c9dc5;
    for (let i = 0; i < key.length; i++) {
        h ^= key.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    // avalanche so similar names don't cluster
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13;
    return (h >>> 0) % 101;
}
function shipName(a, b) {
    const x = String(a).replace(/^@/, "").trim(), y = String(b).replace(/^@/, "").trim();
    const head = x.slice(0, Math.max(1, Math.ceil(x.length / 2)));
    const tail = y.slice(Math.floor(y.length / 2));
    const name = head + tail;
    return name.charAt(0).toUpperCase() + name.slice(1);
}
function verdict(p) {
    if (p >= 95) return "💍 Made in heaven! The wedding is as good as confirmed!";
    if (p >= 85) return "🔥 Amazing pair! Your hearts are truly in sync.";
    if (p >= 70) return "❤️ Very strong connection.";
    if (p >= 55) return "💕 Good chance — just a little more effort!";
    if (p >= 40) return "🙂 Friendship confirmed, love... maybe.";
    if (p >= 25) return "😅 A bit difficult, but hope keeps the world going.";
    if (p >= 10) return "🥶 It's looking cold, friend.";
    return "💔 This pair will only work in dreams.";
}
function displayName(jid) { return `@${String(jid).split("@")[0].split(":")[0]}`; }

module.exports = B.safe("ship", "Love compatibility %. Usage: .ship <name1> + <name2> or .ship @user1 @user2", async (sock, msg, sender, args) => {
    const targets = B.targetJids(msg, []); // mentions + quoted participant (no number-parsing of names)
    let a, b, mentionJids = [];

    if (targets.length >= 2) {
        [a, b] = [displayName(targets[0]), displayName(targets[1])];
        mentionJids = [targets[0], targets[1]];
    } else {
        // strip @number tokens (mentions) from the text, keep plain names
        const text = args.filter((t) => !/^@\d+$/.test(t)).join(" ").trim();
        const parts = text.split(/\s*(?:\+|&|❤️|💘|💕|,|\band\b|\bwith\b)\s*/i).map((s) => s.trim()).filter(Boolean);
        if (targets.length === 1 && parts.length >= 1) {
            a = displayName(targets[0]); b = parts[0]; mentionJids = [targets[0]];
        } else if (targets.length === 1) {
            const me = (msg.key && (msg.key.participant || msg.key.participantAlt)) || sender;
            a = displayName(me); b = displayName(targets[0]);
            mentionJids = [...new Set([me, targets[0]])].filter((j) => String(j).endsWith("@s.whatsapp.net"));
        } else if (parts.length >= 2) {
            a = parts[0]; b = parts.slice(1).join(" ");
        } else if (parts.length === 1 && parts[0].split(/\s+/).length >= 2) {
            const words = parts[0].split(/\s+/);
            a = words[0]; b = words.slice(1).join(" ");
        }
    }

    if (!a || !b || !normalize(a) || !normalize(b)) {
        return B.send(sock, msg, sender,
            "💘 Usage:\n.ship <name1> + <name2>\n.ship @user1 @user2\n.ship @user  (you + them)\nExample: .ship Alex + Sam");
    }

    const p = shipPercent(a, b);
    const filled = Math.round(p / 10);
    const bar = "❤️".repeat(filled) + "🖤".repeat(10 - filled);
    const text = `💘 *Ship Meter*\n\n${a} ❤️ ${b}\nShip name: *${shipName(a, b)}*\n\n${bar} *${p}%*\n\n${verdict(p)}`;

    if (mentionJids.length && sock && typeof sock.sendMessage === "function") {
        return sock.sendMessage(sender, { text, mentions: mentionJids }, { quoted: msg });
    }
    return B.send(sock, msg, sender, text);
});

// exported for tests
module.exports.shipPercent = shipPercent;
module.exports.shipName = shipName;
