// secretDelete.js — delete a secret-bearing command message (.addkey /
// .removekey, any provider) as completely as WhatsApp allows.
//
// Why the old code left the key visible (live report 2026-12-17):
// it only sent a delete-for-everyone (revoke) and swallowed errors.
// In a private chat the bot is the RECIPIENT, not the sender, and
// WhatsApp only lets the original sender delete-for-everyone in DM
// (group admins can delete others' messages in groups). So the revoke
// silently did nothing on the sender's phone.
//
// Best available, both attempted, failures logged scrubbed:
//  1. revoke (delete for everyone) — works when fromMe or group admin.
//  2. chatModify deleteForMe — removes the bot account's own copy.
// In DM the sender may still see their own message; the confirmation
// tells them to delete-for-everyone themselves. Never fake success.
const { scrubSecrets } = require("./secretGuard");

async function deleteSecretMessage(sock, msg, sender, label) {
    const jid = sender || msg?.key?.remoteJid;
    const key = msg?.key || {};
    const isGroup = String(jid || "").endsWith("@g.us");
    const senderOnly = !key.fromMe && !isGroup; // DM: only sender can revoke
    const out = { revokeOk: false, deleteForMeOk: false, senderOnly, isGroup };

    // 1) Delete for everyone (revoke). Attempted in every chat type:
    //    group-admin and own-message deletes succeed; DM recipient
    //    revoke is ignored/rejected by WhatsApp, hence step 2 + note.
    for (let attempt = 0; attempt < 2 && !out.revokeOk; attempt++) {
        try {
            await sock.sendMessage(jid, { delete: key });
            out.revokeOk = true;
        } catch (e) {
            if (attempt === 1) {
                console.log(`[secretDelete] ${label} revoke failed: ${scrubSecrets(e.message)}`);
            } else {
                await new Promise((r) => setTimeout(r, 800));
            }
        }
    }

    // 2) Delete for me (bot account's copy) via app-state sync.
    try {
        if (typeof sock.chatModify === "function") {
            const ts = Number(msg?.messageTimestamp) || Math.floor(Date.now() / 1000);
            await sock.chatModify(
                { deleteForMe: { deleteMedia: true, key, timestamp: ts } }, jid);
            out.deleteForMeOk = true;
        }
    } catch (e) {
        console.log(`[secretDelete] ${label} deleteForMe failed: ${scrubSecrets(e.message)}`);
    }

    console.log(`[secretDelete] ${label} revoke=${out.revokeOk ? "sent" : "failed"} ` +
        `deleteForMe=${out.deleteForMeOk ? "ok" : "failed"} senderOnly=${senderOnly}`);
    return out;
}

// Honest note appended to confirmations when WhatsApp limits us.
function deleteNote(del) {
    if (del && del.senderOnly) {
        return "\n🗑️ Deleted from bot chat. If the key message still shows on your phone, " +
            "delete it for everyone — in private chat WhatsApp only lets the sender do that.";
    }
    return "\n🗑️ Key message deleted.";
}

module.exports = { deleteSecretMessage, deleteNote };
