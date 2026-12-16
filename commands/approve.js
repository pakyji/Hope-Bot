// .approve — owner approves the most recent pending sensitive request.
//   .approve          -> runs the latest pending request (setdp)
//   .approve <id>     -> runs a specific pending request by id
//   .pending          -> list pending requests (see pending.js command)
// Only the owner (OWNER_NUMBER / config.bot.ownerNumber) can approve.
// The bot must be a group admin for setdp to work.

const { latestPending, listPending, removeRequest, isOwner, ownerJid } = require("../pending");

async function runApprovedAction(sock, groupJid, req) {
    if (req.action === "setdp") {
        // value is an image URL, or "file:<path>" for a saved image.
        const fs = require("fs");
        let buf;
        if (req.value.startsWith("file:")) {
            const p = req.value.slice(5);
            buf = fs.readFileSync(p);
            try { fs.unlinkSync(p); } catch (e) {}
        } else {
            const res = await fetch(req.value);
            if (!res.ok) throw new Error("Image download failed");
            buf = Buffer.from(await res.arrayBuffer());
        }
        await sock.updateProfilePicture(groupJid, buf);
        return `The group DP has been changed.`;
    }
    throw new Error("Unknown action: " + req.action);
}

module.exports = {
    name: "approve",
    description: "Owner approves a pending request. Usage: .approve (latest) or .approve <id>",
    async execute(sock, msg, sender, args) {
        const groupJid = sender;
        if (!isOwner(msg, sender)) {
            return await sock.sendMessage(groupJid, {
                text: "Only the owner can do this. Ask the owner for permission."
            }, { quoted: msg });
        }

        const list = listPending(groupJid);
        if (!list.length) {
            return await sock.sendMessage(groupJid, {
                text: "There are no pending requests."
            }, { quoted: msg });
        }

        let req = null;
        if (args.length) {
            req = list.find((r) => r.id === args[0]) || null;
            if (!req) {
                return await sock.sendMessage(groupJid, {
                    text: `Request "${args[0]}" not found. See the list with .pending.`
                }, { quoted: msg });
            }
        } else {
            req = latestPending(groupJid);
        }

        try {
            const done = await runApprovedAction(sock, groupJid, req);
            removeRequest(req.id);
            await sock.sendMessage(groupJid, {
                text: `✅ Approved (request from ${req.requestedBy || "someone"}): ${done}`
            }, { quoted: msg });
        } catch (e) {
            console.error("[approve] Error:", e.message);
            await sock.sendMessage(groupJid, {
                text: "Could not approve — the bot may not be an admin. Make the bot an admin and try again."
            }, { quoted: msg });
        }
    }
};
