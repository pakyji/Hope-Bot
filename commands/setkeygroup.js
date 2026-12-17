// .setkeygroup — owner only, inside a group. Makes THIS group the
// private key group: owner-only .addkey/.removekey work here and the
// bot (as group admin) deletes the key message for everyone, which
// WhatsApp does not allow it to do in private chat (sender-only).
// Safety: refuses groups with more than 2 members (owner + bot), so
// a key never sits in a member group.
// .setkeygroup status — show current setting. .setkeygroup off — clear.
const B = require("../utils/bigPack");
const { isKeyGroup, isKeyGroupSet, setKeyGroupJid, clearKeyGroup, inspectKeyGroup } = require("../utils/keyGroup");

module.exports = B.safe("setkeygroup", "Make this 2-person group the private key group for .addkey (owner only, bot must be admin). Usage: .setkeygroup | .setkeygroup status | .setkeygroup off", async (sock, msg, sender, args) => {
    console.log("[setkeygroup] attempt in " + (String(sender).endsWith("@g.us") ? "group" : "private chat"));
    if (!(await B.requireOwner(sock, msg, sender))) { console.log("[setkeygroup] owner check failed"); return; }
    const arg = (args || []).join(" ").trim().toLowerCase();
    const isGroup = String(sender).endsWith("@g.us");
    if (arg === "status") {
        if (!isKeyGroupSet()) return B.send(sock, msg, sender, "🔐 Key group: not set.");
        if (isGroup && isKeyGroup(sender)) {
            const info = await inspectKeyGroup(sock, sender);
            const members = info.metaOk ? ` Members: ${info.count}.` : "";
            const admin = info.metaOk
                ? (info.botAdmin ? " I am admin ✅" : " Make me admin so I can delete key messages ⚠️")
                : "";
            return B.send(sock, msg, sender, "🔐 This is the key group." + members + admin);
        }
        return B.send(sock, msg, sender, "🔐 Key group is set (another group).");
    }
    if (arg === "off") {
        clearKeyGroup();
        return B.send(sock, msg, sender, "🔐 Key group cleared.");
    }
    if (!isGroup) {
        return B.send(sock, msg, sender, "Type .setkeygroup inside the group (only you + me, and make me admin).");
    }
    const info = await inspectKeyGroup(sock, sender);
    if (!info.metaOk) {
        return B.send(sock, msg, sender, "⚠️ Could not check group members. Try again.");
    }
    if (info.tooMany) {
        return B.send(sock, msg, sender, "⚠️ Key group must have only you + me. Remove the others first.");
    }
    setKeyGroupJid(sender);
    console.log("[setkeygroup] key group set, members=" + info.count + " botAdmin=" + info.botAdmin);
    return B.send(sock, msg, sender, info.botAdmin
        ? "🔐 Key group set. Send .addkey here — I will delete the key message."
        : "🔐 Key group set. Make me admin so I can delete key messages.");
});
