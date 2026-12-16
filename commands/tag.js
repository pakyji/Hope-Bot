// .tag — Mention specific people (not everyone — that's .tagall) with a message.
// Usage: .tag @user [@user2 ...] [message]
//        reply to someone's message with: .tag [message]
//        .tag 15550101234 [message]   (bare numbers = targets)
// Group admins only, to prevent mention spam.
const B = require("../utils/bigPack");

const MAX_TARGETS = 50;

module.exports = B.safe(
    "tag",
    "Tag specific members with a message. Usage: .tag @user [message] or reply + .tag [message] (admins only)",
    async (sock, msg, sender, args) => {
        if (!(await B.requireAdmin(sock, msg, sender))) return;

        const mentioned = B.mentionsOf(msg);
        const quoted = B.quotedCtx(msg);
        const quotedJid = quoted && quoted.participant ? quoted.participant : null;

        // Split args into targets vs message words. @mention tokens and
        // bare phone numbers are targets; everything else is the message.
        const numberTargets = [];
        const words = [];
        for (const token of args || []) {
            if (/^@\d+$/.test(token)) continue; // already in mentionedJid
            if (/^\+?\d{7,15}$/.test(token)) {
                numberTargets.push(token.replace(/\D/g, "") + "@s.whatsapp.net");
                continue;
            }
            words.push(token);
        }
        const rawTargets = [...new Set([...mentioned, ...(quotedJid ? [quotedJid] : []), ...numberTargets])];

        if (!rawTargets.length) {
            return B.send(sock, msg, sender,
                "🏷️ Who should I tag, friend?\n" +
                "Usage: *.tag @user message*\n" +
                "Or reply to someone's message and type *.tag message*.\n" +
                "To tag everyone, use *.tagall*.");
        }

        // Resolve targets against real group participants (handles LID vs
        // phone-number JIDs) and drop anyone who isn't in the group.
        const meta = await B.groupMeta(sock, sender);
        const participants = (meta && meta.participants) || [];
        const byKey = new Map();
        for (const p of participants) {
            if (!p.id) continue;
            byKey.set(p.id, p);
            if (p.lid) byKey.set(p.lid, p);
            if (p.phoneNumber) byKey.set(B.digits(p.phoneNumber), p);
            byKey.set(B.digits(p.id), p);
        }
        const botDigits = B.digits(sock.user && (sock.user.id || sock.user.lid));
        const targets = [];
        const seen = new Set();
        let skipped = 0;
        for (const jid of rawTargets) {
            const p = byKey.get(jid) || byKey.get(B.digits(jid));
            if (participants.length && !p) { skipped++; continue; }
            const id = p ? p.id : jid;
            if (seen.has(id) || (botDigits && B.digits(id) === botDigits)) continue;
            seen.add(id);
            targets.push({ id, display: B.digits((p && p.phoneNumber) || id) });
        }

        if (!targets.length) {
            return B.send(sock, msg, sender,
                "❌ The person to tag was not found in this group, friend. @mention a group member or reply to their message.");
        }
        const capped = targets.slice(0, MAX_TARGETS);
        const message = words.join(" ").trim() || "📣 Attention, friend!";
        const tags = capped.map((t) => "@" + t.display).join(" ");
        let text = `🏷️ ${message}\n\n${tags}`;
        if (targets.length > capped.length) {
            text += `\n\n(${targets.length - capped.length} more — only ${MAX_TARGETS} can be tagged at a time, use .tagall for everyone)`;
        } else if (skipped) {
            text += `\n\n(${skipped} not in the group, skipped)`;
        }
        await sock.sendMessage(sender, {
            text: text.slice(0, 6000),
            mentions: capped.map((t) => t.id),
        }, { quoted: msg });
    }
);
