// .unmute — Everyone can send messages again (turns off announcement mode).
// Admin only, bot must be admin. Also cancels a pending .mute auto-unmute timer.
// Usage: .unmute
const B = require("../utils/bigPack");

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

module.exports = B.safe("unmute", "Everyone can message again (admin). Usage: .unmute", async (sock, msg, sender, _args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const meta = await B.groupMeta(sock, sender);
    const bp = botParticipant(meta, sock);
    if (bp && bp.admin !== "admin" && bp.admin !== "superadmin") {
        return B.send(sock, msg, sender, "❌ I (the bot) am not an admin in this group. Make me an admin first, then .unmute will work.");
    }
    // Cancel any pending auto-unmute timer set by .mute <duration>.
    if (global.__gayMuteTimers && global.__gayMuteTimers.has(sender)) {
        clearTimeout(global.__gayMuteTimers.get(sender));
        global.__gayMuteTimers.delete(sender);
    }
    if (meta && meta.announce === false) {
        return B.send(sock, msg, sender, "🔊 The group is already open — everyone can send messages.");
    }
    try { await sock.groupSettingUpdate(sender, "not_announcement"); }
    catch (e) {
        return B.send(sock, msg, sender, `❌ Unmute failed (${(e && e.message) || "WhatsApp error"}). Check that I'm a group admin.`);
    }
    return B.send(sock, msg, sender, "🔊 Group unmuted — everyone can send messages now.");
});
