// .mute — Only admins can send messages (WhatsApp announcement mode).
// Admin only, bot must be admin.
// Usage: .mute | .mute 30m | .mute 2h | .mute 30 (minutes) — optional
//        auto-unmute after the given time (timer is lost if the bot restarts).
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
// Shared with unmute.js so a manual .unmute cancels a pending auto-unmute.
function timers() {
    if (!global.__gayMuteTimers) global.__gayMuteTimers = new Map();
    return global.__gayMuteTimers;
}
function parseDuration(arg) {
    if (!arg) return null;
    const m = String(arg).trim().toLowerCase().match(/^(\d+)(s|m|h|d)?$/);
    if (!m) return undefined;
    const mult = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2] || "m"];
    const ms = Number(m[1]) * mult;
    if (ms < 10000 || ms > 7 * 86400000) return undefined;
    return ms;
}
function humanMs(ms) {
    if (ms < 60000) return `${Math.round(ms / 1000)} seconds`;
    if (ms < 3600000) return `${Math.round(ms / 60000)} minutes`;
    if (ms < 86400000) return `${Math.round(ms / 3600000)} hours`;
    return `${Math.round(ms / 86400000)} days`;
}

module.exports = B.safe("mute", "Only admins can message (admin). Usage: .mute [30m|2h]", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const durationMs = parseDuration(args && args[0]);
    if (durationMs === undefined) {
        return B.send(sock, msg, sender, "Usage: .mute or .mute 30m / .mute 2h / .mute 1d (max 7 days, it will auto-unmute).");
    }
    const meta = await B.groupMeta(sock, sender);
    const bp = botParticipant(meta, sock);
    if (bp && bp.admin !== "admin" && bp.admin !== "superadmin") {
        return B.send(sock, msg, sender, "❌ I (the bot) am not an admin in this group. Make me an admin first, then .mute will work.");
    }
    const alreadyMuted = !!(meta && meta.announce === true);
    if (alreadyMuted && !durationMs) {
        return B.send(sock, msg, sender, "🔇 The group is already muted — only admins can send messages. Use .unmute to open it.");
    }
    if (!alreadyMuted) {
        try { await sock.groupSettingUpdate(sender, "announcement"); }
        catch (e) {
            return B.send(sock, msg, sender, `❌ Could not mute (${(e && e.message) || "WhatsApp error"}). Check that I am a group admin.`);
        }
    }
    const map = timers();
    if (map.has(sender)) { clearTimeout(map.get(sender)); map.delete(sender); }
    if (durationMs) {
        const t = setTimeout(async () => {
            map.delete(sender);
            try {
                await sock.groupSettingUpdate(sender, "not_announcement");
                await sock.sendMessage(sender, { text: "🔊 Auto-unmuted — everyone can send messages now." });
            } catch (_e) { /* group/bot state changed meanwhile; stay silent */ }
        }, durationMs);
        if (t.unref) t.unref();
        map.set(sender, t);
    }
    return B.send(sock, msg, sender,
        `🔇 Group muted — only admins can send messages now.` +
        (durationMs ? `\n⏰ Auto-unmute in ${humanMs(durationMs)}.` : `\nType .unmute to open it.`));
});
