// .sell — sell inventory items for coins. Shared state: bucket('eco')[userKey] = { coins, xp, inv: { itemId: count } }
const B = require("../utils/bigPack");

// Keep ids/prices in sync with shop.js / buy.js / profile.js
const CATALOG = {
    chai:    { emoji: "☕", name: "Chai",    buy: 50,    sell: 25 },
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

module.exports = B.safe("sell", "Sell an inventory item. Usage: .sell <item> [qty|all]", async (sock, msg, sender, args) => {
    const id = String((args && args[0]) || "").toLowerCase().trim();
    if (!id) {
        return B.send(sock, msg, sender,
            "💸 *Sell*\nUsage: *.sell <item> [qty|all]*\nExample: *.sell chai 2*  •  *.sell pizza all*\nTo see your inventory: *.profile*");
    }
    const item = CATALOG[id];
    if (!item) {
        return B.send(sock, msg, sender,
            `❌ *${id}* is not on the sell list.\nItems: ${Object.keys(CATALOG).join(", ")}`);
    }

    const eco = B.bucket("eco");
    const me = getUser(eco, B.userKey(msg, sender));
    const owned = Math.max(0, Math.floor(Number(me.inv[id]) || 0));
    if (owned < 1) {
        return B.send(sock, msg, sender,
            `❌ You don't have any ${item.emoji} *${item.name}*.\nTo buy: *.buy ${id}*`);
    }

    let qty = 1;
    const qtyArg = String((args && args[1]) || "").toLowerCase().trim();
    if (qtyArg === "all") {
        qty = owned;
    } else if (qtyArg) {
        qty = Number(qtyArg.replace(/,/g, ""));
        if (!Number.isInteger(qty) || qty < 1) {
            return B.send(sock, msg, sender, "❌ Enter a valid quantity.\nExample: *.sell chai 2* or *.sell chai all*");
        }
    }
    if (qty > owned) {
        return B.send(sock, msg, sender,
            `❌ You don't have that many ${item.emoji} *${item.name}* — you only have *${fmt(owned)}*.`);
    }

    const total = item.sell * qty;
    me.inv[id] = owned - qty;
    if (me.inv[id] <= 0) delete me.inv[id];
    me.coins += total;
    const xpGain = Math.max(1, Math.floor(total / 100));
    me.xp += xpGain;
    B.saveState();

    return B.send(sock, msg, sender,
        `✅ Sold! ${item.emoji} *${item.name}* x${qty}\n` +
        `🪙 Received: *${fmt(total)} coins*  •  ⭐ +${fmt(xpGain)} XP\n` +
        `👛 Coins now: *${fmt(me.coins)}*  •  🎒 Remaining ${item.name}: *${fmt(me.inv[id] || 0)}*`);
});
