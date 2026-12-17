// .addkey <provider> <key> — owner only, private chat OR the private
// key group (.setkeygroup, owner + bot only, bot admin). Key is
// stored AES-256-GCM encrypted in Neon and auto-syncs to Professor +
// psaccount rotation. The command message is deleted for EVERY
// provider, success or failure (owner order 2026-12-17: "Add k bad
// key delete kar de chat se — keys koi bhi ho"). In DM WhatsApp only
// lets the sender delete-for-everyone, so the message can stay on
// the owner's phone; in the key group the bot admin-deletes it for
// everyone (owner order 2026-12-17: "Add hui but chat se delete ni
// hui"). Other groups: blocked + delete attempt + rotate warning.
const { isOwner } = require("../utils/psBridge");
const keySync = require("../utils/keySync");
const { deleteSecretMessage, deleteNote } = require("../utils/secretDelete");
const { scrubSecrets } = require("../utils/secretGuard");
const { isKeyGroup, inspectKeyGroup } = require("../utils/keyGroup");
module.exports = {
    name: "addkey",
    description: "Owner only (private/key group): .addkey <provider> <key> — syncs to all bots",
    async execute(sock, msg, sender, args) {
        const isGroup = String(sender).endsWith("@g.us");
        const inKeyGroup = isGroup && isKeyGroup(sender);
        // Delete first, whatever happens, so the key does not sit in chat.
        const del = await deleteSecretMessage(sock, msg, sender, "addkey");
        if (isGroup && !inKeyGroup) { console.log("[addkey] group attempt blocked"); return sock.sendMessage(sender, { text: "⚠️ Use .addkey in private chat or your key group only. That key is exposed now — rotate it." }); }
        if (!(await isOwner(sock, msg))) { console.log("[addkey] non-owner blocked"); return; }
        let note = deleteNote(del);
        if (inKeyGroup) {
            const info = await inspectKeyGroup(sock, sender);
            if (!info.metaOk) { console.log("[addkey] key group check failed"); return sock.sendMessage(sender, { text: "⚠️ Could not check key group members. Key not added — try again." }); }
            if (info.tooMany) { console.log("[addkey] key group has extra members, refused"); return sock.sendMessage(sender, { text: "⚠️ Key group has extra members. Key not added — remove them first. That key is exposed now — rotate it." }); }
            if (!info.botAdmin) { console.log("[addkey] bot not admin in key group, refused"); return sock.sendMessage(sender, { text: "⚠️ Key not added. Make me admin in this group so I can delete key messages, then send again. Delete that message yourself." }); }
            note = del.revokeOk ? "\n🗑️ Key message deleted." : "\n⚠️ Could not delete the key message — delete it yourself.";
        }
        const provider = String((args && args[0]) || "").toLowerCase();
        const key = String((args && args[1]) || "").trim();
        if (!keySync.PROVIDERS[provider] || !key) {
            return sock.sendMessage(sender, { text:
                "Usage: .addkey <provider> <key>\nProviders: " + Object.keys(keySync.PROVIDERS).join(", ") + note });
        }
        try {
            const out = await keySync.addKey(provider, key);
            if (out.rejected) {
                console.log(`[addkey] ${out.provider} key rejected (invalid, HTTP ${out.http})`);
                return sock.sendMessage(sender, { text:
                    `❌ That ${out.provider} key is invalid (auth failed). Not added.` + note });
            }
            console.log(`[addkey] ${out.provider} key added #${out.hash} (${out.status})`);
            // Success reply format is fixed by owner order 2026-12-17
            // ("Ye reply rakho") — exact short format, no extra lines.
            await sock.sendMessage(sender, { text:
                `✅ ${out.provider} key added. Professor + psaccount will pick it up within 5 minutes.` });
            if (inKeyGroup && !del.revokeOk) {
                await sock.sendMessage(sender, { text: "⚠️ Could not delete the key message — delete it yourself." });
            }
        } catch (e) {
            console.log("[addkey] failed:", scrubSecrets(e.message));
            await sock.sendMessage(sender, { text: "❌ Could not add key: " + scrubSecrets(e.message) + note });
        }
    },
};
