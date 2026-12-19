// .revoke — Revoke the group invite link and issue a fresh one (admins only).
// Usage: .revoke
const B = require("../utils/bigPack");

module.exports = B.safe("revoke", "Revoke the group invite link and get a new link (admin). Usage: .revoke", async (sock, msg, sender, _args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    let code;
    try {
        code = await sock.groupRevokeInvite(sender);
        if (code && typeof code !== "string") code = code.code || code.inviteCode || null;
        if (!code && typeof sock.groupInviteCode === "function") {
            code = await sock.groupInviteCode(sender).catch(() => null);
        }
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ Could not revoke the invite link. Check that I (the bot) am a group admin, then try again.");
    }
    if (!code) {
        return B.send(sock, msg, sender, "⚠️ The old invite link was revoked, but a new link could not be fetched yet. Try again in a little while.");
    }
    return B.send(sock, msg, sender,
        "🔗 The old invite link has been revoked — it will no longer work.\n\n" +
        `New link:\nhttps://chat.whatsapp.com/${code}`);
});
