// .buy — buy shop items into inventory. Shared state: bucket('eco')[userKey] = { coins, xp, inv: { itemId: count } }
const B = require("../utils/bigPack");

// Keep ids/prices in sync with shop.js / sell.js / profile.js
const CATALOG = {
    chai:    { emoji: "☕", name: "Tea",    buy: 50,    sell: 25 },
    pizza:   { emoji: "🍕", name: "Pizza",   buy: 200,   sell: 100 },
    shield:  { emoji: "🛡️", name: "Shield",  buy: 600,   sell: 300 },
    sword:   { emoji: "⚔️", name: "Sword",   buy: 800,   sell: 400 },
    phone:   { emoji: "📱", name: "Phone",   buy: 1000,  sell: 600 },
    bike:    { emoji: "🏍️", name: "Bike",    buy: 2500,  sell: 1500 },
    trophy:  { emoji: "🏆", name: "Trophy",  buy: 5000,  sell: 2500 },
    car:     { emoji: "🚗", name: "Car",     buy: 10000, sell: 6000 },
    diamond: { emoji: "💎", name: "Diamond", buy: 25000, sell: 15000 },
    crown:   { emoji: "👑", name: "Crown",   buy: 50000, sell: 30000 },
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

module.exports = B.safe("buy", "Buy a shop item. Usage: .buy <item> [qty]", async (sock, msg, sender, args) => {
    const id = String((args && args[0]) || "").toLowerCase().trim();
    if (!id) {
        return B.send(sock, msg, sender,
            "🛒 *Buy*\nUsage: *.buy <item> [qty]*\nExample: *.buy chai 3*\nTo see the items: *.shop*");
    }
    const item = CATALOG[id];
    if (!item) {
        return B.send(sock, msg, sender,
            `❌ *${id}* is not in the shop.\nItems: ${Object.keys(CATALOG).join(", ")}\nFor details: *.shop*`);
    }
    let qty = 1;
    if (args[1] !== undefined) {
        qty = Number(String(args[1]).replace(/,/g, ""));
        if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
            return B.send(sock, msg, sender, "❌ Quantity must be between 1 and 100.\nExample: *.buy chai 3*");
        }
    }

    const eco = B.bucket("eco");
    const me = getUser(eco, B.userKey(msg, sender));
    const total = item.buy * qty;
    if (me.coins < total) {
        return B.send(sock, msg, sender,
            `❌ Not enough coins!\n${item.emoji} *${item.name}* x${qty} = 🪙 *${fmt(total)} coins*\n` +
            `👛 You have: *${fmt(me.coins)}* (you need *${fmt(total - me.coins)}* more)`);
    }

    me.coins -= total;
    me.inv[id] = Math.max(0, Math.floor(Number(me.inv[id]) || 0)) + qty;
    const xpGain = Math.max(1, Math.floor(total / 50));
    me.xp += xpGain;
    B.saveState();

    return B.send(sock, msg, sender,
        `✅ Purchased! ${item.emoji} *${item.name}* x${qty}\n` +
        `🪙 Spent: *${fmt(total)} coins*  •  ⭐ +${fmt(xpGain)} XP\n` +
        `👛 Remaining coins: *${fmt(me.coins)}*  •  🎒 In inventory: *${fmt(me.inv[id])}*`);
});
