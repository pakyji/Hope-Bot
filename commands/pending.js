// .pending — list pending owner-approval requests in this group.
// Shows each request's id, action, value and who asked for it.
// Owner approves with .approve (latest) or .approve <id>.

const { listPending } = require("../pending");

module.exports = {
    name: "pending",
    description: "List pending owner-approval requests. Usage: .pending",
    async execute(sock, msg, sender, _args) { const B=require("../utils/bigPack"); if(!(await B.requireOwner(sock,msg,sender))) return;
        const list = listPending(sender);
        if (!list.length) {
            return await sock.sendMessage(sender, {
                text: "There are no pending requests."
            }, { quoted: msg });
        }
        const lines = list.map((r, i) => {
            const who = r.requestedBy ? ` (${r.requestedBy})` : "";
            return `${i + 1}. [${r.id}] ${r.action}: ${r.value}${who}`;
        });
        await sock.sendMessage(sender, {
            text: `⏳ Pending requests (the owner can approve with .approve):\n${lines.join("\n")}`
        }, { quoted: msg });
    }
};
