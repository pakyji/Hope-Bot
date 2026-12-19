// warn.js — warn a member (admin). Strong notification at 3 warns.
// Storage: bucket('warns')[groupJid][targetJid] = count (number)
const B = require("../utils/bigPack");

const LIMIT = 3;

function normalize(jid) {
    return String(jid || "").replace(/:\d+@/, "@");
}

async function sendMentions(sock, msg, sender, text, mentions) {
    try {
        return await sock.sendMessage(sender, { text, mentions }, { quoted: msg });
    } catch (_e) {
        return B.send(sock, msg, sender, text);
    }
}

module.exports = B.safe("warn", "Warn a member (admin) — .warn @user [reason], alert at 3 warns", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;

    const me = sock && sock.user && (sock.user.id || sock.user.lid);
    const self = B.participant ? B.participant(msg, sender) : msg.key && msg.key.participant;
    let targets = B.targetJids(msg, args).map(normalize);
    targets = [...new Set(targets)].filter((t) => t && !t.endsWith("@g.us"));

    if (!targets.length) {
        return B.send(sock, msg, sender, "⚠️ Who should be warned? Type *.warn @user [reason]*, or reply to their message with *.warn*.");
    }
    if (targets.some((t) => me && B.digits(t) === B.digits(me))) {
        return B.send(sock, msg, sender, "😅 What would warning me achieve? You cannot warn the bot.");
    }
    if (targets.some((t) => self && B.digits(t) === B.digits(self))) {
        return B.send(sock, msg, sender, "😅 Warn yourself? That is not going to work.");
    }

    // Reason = args minus mentions / phone numbers
    const reason = (args || [])
        .filter((a) => String(a).replace(/\D/g, "").length < 7)
        .join(" ")
        .trim()
        .slice(0, 300);

    const warns = B.bucket("warns");
    if (!warns[sender] || typeof warns[sender] !== "object") warns[sender] = {};
    const group = warns[sender];

    const lines = [];
    let limitHit = false;
    for (const target of targets) {
        const prev = Number(group[target]) || 0;
        const count = prev + 1;
        group[target] = count;
        lines.push(`⚠️ @${B.digits(target)} warned — *${count}/${LIMIT}* warns${reason ? `\nReason: ${reason}` : ""}`);
        if (count >= LIMIT) limitHit = true;
    }
    B.saveState();

    let text = lines.join("\n");
    if (limitHit) {
        text += `\n\n🚨 *${LIMIT} warns reached!* Admins, it is time to take action (kick/mute is your call). The next offence will mean direct action.`;
    }
    return sendMentions(sock, msg, sender, text, targets);
});
