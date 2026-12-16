// .profile — economy profile card. Shared state: bucket('eco')[userKey] = { coins, xp, inv: { itemId: count } }
const B = require("../utils/bigPack");

// Keep ids/prices in sync with shop.js / buy.js / sell.js (sell price = net-worth value)
const CATALOG = {
    chai:    { emoji: "☕", name: "Tea",    sell: 25 },
    pizza:   { emoji: "🍕", name: "Pizza",   sell: 100 },
    shield:  { emoji: "🛡️", name: "Shield",  sell: 300 },
    sword:   { emoji: "⚔️", name: "Sword",   sell: 400 },
    phone:   { emoji: "📱", name: "Phone",   sell: 600 },
    bike:    { emoji: "🏍️", name: "Bike",    sell: 1500 },
    trophy:  { emoji: "🏆", name: "Trophy",  sell: 2500 },
    car:     { emoji: "🚗", name: "Car",     sell: 6000 },
    diamond: { emoji: "💎", name: "Diamond", sell: 15000 },
    crown:   { emoji: "👑", name: "Crown",   sell: 30000 },
};

function getUser(eco, key) {
    if (!eco[key] || typeof eco[key] !== "object") eco[key] = { coins: 0, xp: 0, inv: {} };
    const u = eco[key];
    u.coins = Math.max(0, Math.floor(Number(u.coins) || 0));
    u.xp = Math.max(0, Math.floor(Number(u.xp) || 0));
    if (!u.inv || typeof u.inv !== "object" || Array.isArray(u.inv)) u.inv = {};
    return u;
}
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
// Level L needs (L-1)^2 * 100 XP; next level at L^2 * 100 XP.
const levelOf = (xp) => Math.floor(Math.sqrt(xp / 100)) + 1;
function titleOf(level, coins) {
    if (coins >= 100000) return "👑 Syndicate King";
    if (level >= 20) return "🌟 Legend";
    if (level >= 15) return "🔥 Master";
    if (level >= 10) return "⚔️ Warrior";
    if (level >= 7) return "🛡️ Knight";
    if (level >= 5) return "🎯 Hunter";
    if (level >= 3) return "🌱 Explorer";
    if (level >= 2) return "🐣 Beginner";
    return "👶 Newbie";
}

module.exports = B.safe("profile", "Economy profile card. Usage: .profile [@user]", async (sock, msg, sender, args) => {
    const eco = B.bucket("eco");
    const targets = B.targetJids(msg, args || []);
    const key = targets.length ? B.digits(targets[0]) : B.userKey(msg, sender);
    const u = getUser(eco, key);

    const level = levelOf(u.xp);
    const curFloor = (level - 1) * (level - 1) * 100;
    const nextAt = level * level * 100;
    const span = Math.max(1, nextAt - curFloor);
    const done = Math.min(span, Math.max(0, u.xp - curFloor));
    const filled = Math.round((done / span) * 10);
    const bar = "█".repeat(filled) + "░".repeat(10 - filled);

    let invValue = 0;
    let invCount = 0;
    const invLines = [];
    for (const [id, raw] of Object.entries(u.inv)) {
        const count = Math.max(0, Math.floor(Number(raw) || 0));
        if (!count) continue;
        invCount += count;
        const item = CATALOG[id];
        if (item) invValue += item.sell * count;
        invLines.push(`${item ? item.emoji : "📦"} ${item ? item.name : id} x${fmt(count)}`);
    }

    return B.send(sock, msg, sender,
        `🪪 *PROFILE CARD*\n` +
        `👤 @${B.digits(key) || key}\n` +
        `🏅 Title: *${titleOf(level, u.coins)}*\n` +
        `━━━━━━━━━━━━\n` +
        `📈 Level: *${fmt(level)}*  •  ⭐ XP: *${fmt(u.xp)}*\n` +
        `${bar} ${fmt(done)}/${fmt(span)} XP (next level: ${fmt(nextAt - u.xp)} XP remaining)\n` +
        `🪙 Coins: *${fmt(u.coins)}*\n` +
        `💎 Net worth: *${fmt(u.coins + invValue)} coins* (inventory value ${fmt(invValue)})\n` +
        `━━━━━━━━━━━━\n` +
        `🎒 *Inventory (${fmt(invCount)} items)*\n` +
        (invLines.length ? invLines.join("\n") : "Empty, friend — buy something from *.shop*!") +
        `\n━━━━━━━━━━━━\n🛒 *.shop*  •  🎁 *.gift @user <amount>*  •  🏆 *.achievement*`);
});
