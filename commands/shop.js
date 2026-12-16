// .shop — economy shop catalog. Shared state: bucket('eco')[userKey] = { coins, xp, inv: { itemId: count } }
const B = require("../utils/bigPack");

const CATALOG = [
    { id: "chai",    emoji: "☕", name: "Chai",          buy: 50,    sell: 25,    desc: "Hot tea for friends" },
    { id: "pizza",   emoji: "🍕", name: "Pizza",         buy: 200,   sell: 100,   desc: "Syndicate party pizza" },
    { id: "shield",  emoji: "🛡️", name: "Shield",        buy: 600,   sell: 300,   desc: "Protection gear" },
    { id: "sword",   emoji: "⚔️", name: "Sword",         buy: 800,   sell: 400,   desc: "Sword for battle" },
    { id: "phone",   emoji: "📱", name: "Phone",         buy: 1000,  sell: 600,   desc: "Brand new smartphone" },
    { id: "bike",    emoji: "🏍️", name: "Bike",          buy: 2500,  sell: 1500,  desc: "Fast, speedy bike" },
    { id: "trophy",  emoji: "🏆", name: "Trophy",        buy: 5000,  sell: 2500,  desc: "Champion's trophy" },
    { id: "car",     emoji: "🚗", name: "Car",           buy: 10000, sell: 6000,  desc: "Luxurious car" },
    { id: "diamond", emoji: "💎", name: "Diamond",       buy: 25000, sell: 15000, desc: "Shining diamond" },
    { id: "crown",   emoji: "👑", name: "Crown",         buy: 50000, sell: 30000, desc: "King's crown" },
];

function getUser(eco, key) {
    if (!eco[key] || typeof eco[key] !== "object") eco[key] = { coins: 0, xp: 0, inv: {} };
    const u = eco[key];
    u.coins = Math.max(0, Math.floor(Number(u.coins) || 0));
    u.xp = Math.max(0, Math.floor(Number(u.xp) || 0));
    if (!u.inv || typeof u.inv !== "object" || Array.isArray(u.inv)) u.inv = {};
    return u;
}
const fmt = (n) => Number(n || 0).toLocaleString("en-US");

module.exports = B.safe("shop", "Economy shop. Usage: .shop [item]", async (sock, msg, sender, args) => {
    const eco = B.bucket("eco");
    const me = getUser(eco, B.userKey(msg, sender));
    const wanted = String((args && args[0]) || "").toLowerCase().trim();

    if (wanted) {
        const item = CATALOG.find((i) => i.id === wanted);
        if (!item) {
            return B.send(sock, msg, sender,
                `❌ *${wanted}* is not in the shop, friend.\nFor the full list: *.shop*`);
        }
        const owned = Math.max(0, Math.floor(Number(me.inv[item.id]) || 0));
        return B.send(sock, msg, sender,
            `${item.emoji} *${item.name}* (\`${item.id}\`)\n` +
            `${item.desc}\n\n` +
            `🪙 Buy price: *${fmt(item.buy)} coins*\n` +
            `💸 Sell price: *${fmt(item.sell)} coins*\n` +
            `🎒 You own: *${fmt(owned)}*\n` +
            `👛 Your coins: *${fmt(me.coins)}*\n\n` +
            `To buy: *.buy ${item.id}*  •  To sell: *.sell ${item.id}*`);
    }

    const lines = CATALOG.map((i) => {
        const owned = Math.max(0, Math.floor(Number(me.inv[i.id]) || 0));
        return `${i.emoji} *${i.name}* — 🪙 ${fmt(i.buy)} coins${owned ? `  (🎒 x${fmt(owned)})` : ""}\n    \`.buy ${i.id}\` • sell ${fmt(i.sell)}`;
    });
    return B.send(sock, msg, sender,
        `🛒 *SYNDICATE SHOP*\n` +
        `👛 Your coins: *${fmt(me.coins)}*  •  ⭐ XP: *${fmt(me.xp)}*\n` +
        `━━━━━━━━━━━━\n${lines.join("\n")}\n━━━━━━━━━━━━\n` +
        `Buy: *.buy <item> [qty]*  •  Sell: *.sell <item> [qty]*\n` +
        `Detail: *.shop <item>*  •  Profile: *.profile*`);
});
