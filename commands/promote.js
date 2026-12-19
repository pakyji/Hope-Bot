// .promote — Make member(s) group admin. Admin only, bot must be admin.
// Usage: .promote @user [@user2] | reply to their message with .promote
//        | .promote 15550101234
const B = require("../utils/bigPack");

function tag(j) { return `@${String(j).split("@")[0].split(":")[0]}`; }
async function sendMentions(sock, msg, sender, text, mentions) {
    try { return await sock.sendMessage(sender, { text, mentions }, { quoted: msg }); }
    catch (_e) { return B.send(sock, msg, sender, text); }
}
function findParticipant(meta, jid) {
    if (!meta) return null;
    const d = B.digits(jid);
    return (meta.participants || []).find((p) =>
        p.id === jid || p.lid === jid ||
        (d && (B.digits(p.id) === d || B.digits(p.phoneNumber) === d || B.digits(p.lid) === d))) || null;
}
function botParticipant(meta, sock) {
    const ids = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean);
    for (const id of ids) { const p = findParticipant(meta, id); if (p) return p; }
    return null;
}

module.exports = B.safe("promote", "Make member admin (admin). Usage: .promote @user", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const targets = B.targetJids(msg, args);
    if (!targets.length) {
        return B.send(sock, msg, sender, "Usage: .promote @user\nOr reply to someone's message and type .promote, or .promote 15550101234.");
    }
    const meta = await B.groupMeta(sock, sender);
    const bp = botParticipant(meta, sock);
    if (bp && bp.admin !== "admin" && bp.admin !== "superadmin") {
        return B.send(sock, msg, sender, "❌ I (the bot) am not an admin in this group. Make me an admin first, then .promote will work.");
    }
    const toPromote = [], lines = [];
    for (const t of targets) {
        const p = findParticipant(meta, t);
        if (meta && !p) { lines.push(`⏭️ ${tag(t)} — is not a member of the group; add them first with .add.`); continue; }
        if (p && (p.admin === "admin" || p.admin === "superadmin")) { lines.push(`⏭️ ${tag(p.id)} is already an admin.`); continue; }
        const jid = p ? p.id : t;
        if (!toPromote.includes(jid)) toPromote.push(jid);
    }
    if (toPromote.length) {
        let results = null;
        try { results = await sock.groupParticipantsUpdate(sender, toPromote, "promote"); }
        catch (e) {
            return B.send(sock, msg, sender, `❌ Could not promote (${(e && e.message) || "WhatsApp error"}). Check that I am a group admin.`);
        }
        let freshMeta = null;
        if (!results || !results.length) freshMeta = await B.groupMeta(sock, sender);
        for (const jid of toPromote) {
            const r = (results || []).find((x) => x && (x.jid === jid || (B.digits(x.jid) && B.digits(x.jid) === B.digits(jid))));
            const status = r ? String(r.status || "") : undefined;
            if (status === "200") lines.push(`✅ ${tag(jid)} is now a group admin. 🛡️`);
            else if (status) lines.push(`❌ ${tag(jid)} was not promoted (WhatsApp status ${status}).`);
            else {
                const p = freshMeta && findParticipant(freshMeta, jid);
                if (p && (p.admin === "admin" || p.admin === "superadmin")) lines.push(`✅ ${tag(jid)} is now a group admin. 🛡️`);
                else if (freshMeta) lines.push(`❌ ${tag(jid)} promotion was not confirmed.`);
                else lines.push(`⚠️ WhatsApp did not confirm ${tag(jid)} — check the group info.`);
            }
        }
    }
    return sendMentions(sock, msg, sender, lines.join("\n"), toPromote);
});
