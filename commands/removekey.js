// .removekey <provider> <index|hash> — owner only, private chat OR
// the private key group (.setkeygroup). Command message deleted
// like .addkey (owner order 2026-12-17); in the key group the bot
// admin-deletes it for everyone.
const { isOwner } = require("../utils/psBridge");
const keySync = require("../utils/keySync");
const { deleteSecretMessage, deleteNote } = require("../utils/secretDelete");
const { scrubSecrets } = require("../utils/secretGuard");
const { isKeyGroup, inspectKeyGroup } = require("../utils/keyGroup");
module.exports = {
    name: "removekey",
    description: "Owner only (private/key group): .removekey <provider> <index|hash>",
    async execute(sock, msg, sender, args) {
        const isGroup = String(sender).endsWith("@g.us");
        const inKeyGroup = isGroup && isKeyGroup(sender);
        const del = await deleteSecretMessage(sock, msg, sender, "removekey");
        if (isGroup && !inKeyGroup) {
            return sock.sendMessage(sender, { text: "⚠️ Use .removekey in private chat or your key group only." });
        }
        if (!(await isOwner(sock, msg))) return;
        let note = deleteNote(del);
        if (inKeyGroup) {
            const info = await inspectKeyGroup(sock, sender);
            if (!info.metaOk) return sock.sendMessage(sender, { text: "⚠️ Could not check key group members. Try again." });
            if (info.tooMany) return sock.sendMessage(sender, { text: "⚠️ Key group has extra members. Remove them first, then try again." });
            if (!info.botAdmin) return sock.sendMessage(sender, { text: "⚠️ Make me admin in this group so I can delete messages, then send again. Delete that message yourself." });
            note = del.revokeOk ? "\n🗑️ Message deleted." : "\n⚠️ Could not delete the message — delete it yourself.";
        }
        const provider = String((args && args[0]) || "").toLowerCase();
        const which = String((args && args[1]) || "").trim();
        if (!keySync.PROVIDERS[provider] || !which) {
            return sock.sendMessage(sender, { text: `Usage: .removekey <provider> <index|hash> (see .keys)${note}` });
        }
        try {
            const done = await keySync.removeKey(provider, which);
            await sock.sendMessage(sender, { text: (done
                ? `✅ ${provider} key removed from all bots (within 5 minutes).`
                : "❌ No such synced key. Check .keys") + note });
        } catch (e) {
            await sock.sendMessage(sender, { text: `❌ Could not remove key: ${scrubSecrets(e.message)}${note}` });
        }
    },
};
