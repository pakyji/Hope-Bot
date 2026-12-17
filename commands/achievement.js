// .achievement — achievements from xp / coins / inventory.
// Shared state: bucket('eco')[userKey] = { coins, xp, inv: { itemId: count } }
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

function achievementsFor(u) {
    let invTotal = 0;
    let invKinds = 0;
    for (const raw of Object.values(u.inv)) {
        const c = Math.max(0, Math.floor(Number(raw) || 0));
        if (c > 0) { invTotal += c; invKinds += 1; }
    }
    const owned = (id) => Math.max(0, Math.floor(Number(u.inv[id]) || 0));
    // [emoji, title, current, target, unit]
    return [
        ["🌱", "First Step", u.xp, 1, "XP"],
        ["⭐", "XP Starter", u.xp, 100, "XP"],
        ["🌟", "XP Pro", u.xp, 500, "XP"],
        ["🔥", "XP Master", u.xp, 1000, "XP"],
        ["🚀", "XP Legend", u.xp, 5000, "XP"],
        ["🪙", "First Earnings", u.coins, 100, "coins"],
        ["💰", "Rich Friend", u.coins, 1000, "coins"],
        ["🏦", "community Tycoon", u.coins, 10000, "coins"],
        ["👑", "Coin King", u.coins, 100000, "coins"],
        ["🎒", "First Purchase", invTotal, 1, "items"],
        ["🛍️", "Collector", invTotal, 5, "items"],
        ["🏬", "Big Collector", invTotal, 20, "items"],
        ["🧩", "Variety Collector", invKinds, 3, "kinds"],
        ["🎨", "Full Collection", invKinds, 5, "kinds"],
        ["💎", "Diamond Owner", owned("diamond"), 1, "diamond"],
        ["👑", "Crown Owner", owned("crown"), 1, "crown"],
    ];
}

module.exports = B.safe("achievement", "Your achievements. Usage: .achievement [@user]", async (sock, msg, sender, args) => {
    const eco = B.bucket("eco");
    const targets = B.targetJids(msg, args || []);
    const key = targets.length ? B.digits(targets[0]) : B.userKey(msg, sender);
    const u = getUser(eco, key);

    const list = achievementsFor(u);
    const unlocked = list.filter(([, , cur, target]) => cur >= target);
    const locked = list.filter(([, , cur, target]) => cur < target);
    // Closest locked achievement (highest progress %) as the "next goal".
    const next = locked.slice().sort((a, b) => b[2] / b[3] - a[2] / a[3])[0];

    const lines = list.map(([emoji, title, cur, target, unit]) =>
        cur >= target
            ? `✅ ${emoji} *${title}*`
            : `🔒 ${emoji} ${title} — ${fmt(cur)}/${fmt(target)} ${unit}`);

    return B.send(sock, msg, sender,
        `🏆 *ACHIEVEMENTS* — @${B.digits(key) || key}\n` +
        `Unlocked: *${unlocked.length}/${list.length}*  •  ⭐ ${fmt(u.xp)} XP  •  🪙 ${fmt(u.coins)} coins\n` +
        `━━━━━━━━━━━━\n${lines.join("\n")}\n━━━━━━━━━━━━\n` +
        (next
            ? `🎯 Next goal: *${next[1]}* — you need *${fmt(next[3] - next[2])} more ${next[4]}*!`
            : `🎉 Amazing, friend — all achievements unlocked!`));
});
