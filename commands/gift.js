// .gift — gift coins to another user. Shared state: bucket('eco')[userKey] = { coins, xp, inv: { itemId: count } }
const B = require("../utils/bigPack");

function getUser(eco, key) {
    if (!eco[key] || typeof eco[key] !== "object") eco[key] = { coins: 0, xp: 0, inv: {} };
    const u = eco[key];
    u.coins = Math.max(0, Math.floor(Number(u.coins) || 0));
    u.xp = Math.max(0, Math.floor(Number(u.xp) || 0));
    if (!u.inv || typeof u.inv !== "object" || Array.isArray(u.inv)) u.inv = {};
    return u;
}
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const usage =
    "🎁 *Gift Coins*\nUsage: *.gift @user <amount>*\n" +
    "Example: *.gift @15550101234 500*\n" +
    "Or reply to someone's message: *.gift 500*";

module.exports = B.safe("gift", "Gift coins to a user. Usage: .gift @user <amount>", async (sock, msg, sender, args) => {
    const tokens = (args || []).map((a) => String(a).trim()).filter(Boolean);
    // Mention / quoted-reply targets first (no args, so a big amount is never mistaken for a phone number).
    let targets = B.targetJids(msg, []);
    let amount = null;

    if (targets.length) {
        const targetDigits = B.digits(targets[0]);
        for (const t of tokens) {
            if (t.startsWith("@")) continue;
            const clean = t.replace(/,/g, "");
            if (/^\d+$/.test(clean) && clean !== targetDigits) { amount = Number(clean); break; }
        }
    } else {
        // No mention/reply: expect a phone number (>=7 digits) plus an amount, in any order.
        const nums = tokens.map((t) => t.replace(/^@/, "").replace(/,/g, "")).filter((t) => /^\d+$/.test(t));
        if (nums.length >= 2) {
            const phone = nums.find((n) => n.length >= 7 && n !== nums[nums.length - 1]) ||
                          nums.find((n) => n.length >= 7);
            if (phone) {
                targets = B.targetJids(msg, [phone]);
                const rest = [...nums];
                rest.splice(rest.indexOf(phone), 1);
                amount = Number(rest[0]);
            }
        }
    }

    if (!targets.length || amount === null) return B.send(sock, msg, sender, usage);
    if (!Number.isSafeInteger(amount) || amount < 1) {
        return B.send(sock, msg, sender, `❌ The amount must be 1 or more.\n${usage}`);
    }

    const myKey = B.userKey(msg, sender);
    const targetKey = B.digits(targets[0]);
    if (!targetKey) return B.send(sock, msg, sender, usage);
    if (targetKey === B.digits(myKey)) {
        return B.send(sock, msg, sender, "😄 A gift for yourself? Send it to someone else!");
    }

    const eco = B.bucket("eco");
    const me = getUser(eco, myKey);
    if (me.coins < amount) {
        return B.send(sock, msg, sender,
            `❌ Not enough coins!\n🎁 Gift: 🪙 *${fmt(amount)} coins*\n` +
            `👛 You have: *${fmt(me.coins)}* (you need *${fmt(amount - me.coins)}* more)`);
    }

    const other = getUser(eco, targetKey);
    me.coins -= amount;
    other.coins += amount;
    /* no flat XP farm */ // generosity bonus
    B.saveState();

    return B.send(sock, msg, sender,
        `🎁 Gift sent!\n` +
        `🪙 *${fmt(amount)} coins* → @${targetKey}\n` +
        `👛 Your remaining coins: *${fmt(me.coins)}*  •  ⭐ +5 XP (generosity bonus)`);
});
