// .linkgroup — Get the group invite link. Admins only (link is sensitive);
// bot must be admin. Usage: .linkgroup [reset]  (reset revokes old link, makes new)
const B = require("../utils/bigPack");

module.exports = B.safe(
    "linkgroup",
    "Get group invite link. Usage: .linkgroup [reset] (admins only)",
    async (sock, msg, sender, args) => {
        if (!(await B.requireAdmin(sock, msg, sender))) return;
        const reset = ["reset", "revoke", "new"].includes(String(args[0] || "").toLowerCase());
        let code;
        try {
            code = reset ? await sock.groupRevokeInvite(sender) : await sock.groupInviteCode(sender);
        } catch (_e) {
            return B.send(
                sock, msg, sender,
                "❌ Could not get the invite link. Check that the Hope Bot is a group admin."
            );
        }
        if (!code) return B.send(sock, msg, sender, "❌ Could not get the invite link. Please try again.");
        const meta = await B.groupMeta(sock, sender);
        const title = (meta && meta.subject) || "Group";
        return B.send(
            sock, msg, sender,
            `🔗 *${title} — Invite Link*${reset ? "\n♻️ The old link was cancelled and a new one created." : ""}\n\nhttps://chat.whatsapp.com/${code}\n\n⚠️ Anyone with this link can join the group, so share it carefully. New link: .linkgroup reset`
        );
    }
);
