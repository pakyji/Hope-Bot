// .tagall — Tag/mention every member of the group.
// Usage: .tagall [optional message]
// Only works in groups. Sends one message that mentions all participants.

const B = require("../utils/bigPack");
const P = require("../utils/protect-broadcast");
module.exports = {
    name: "tagall",
    description: "Tag all group members. Usage: .tagall [message]",
    async execute(sock, msg, sender, args) {
        if (!sender.endsWith("@g.us")) {
            return await sock.sendMessage(sender, {
                text: "This command only works in a group."
            }, { quoted: msg });
        }

        if (!(await B.requireAdmin(sock, msg, sender))) return;
        const gate = P.tryAcquireTagall(sender);
        if (!gate.allowed) {
            return await sock.sendMessage(sender, { text: P.denialMessage(gate) }, { quoted: msg });
        }
        try {
            const metadata = await sock.groupMetadata(sender);
            const participants = (metadata.participants || []).map(p => p.id).filter(Boolean);

            if (!participants.length) {
                return await sock.sendMessage(sender, {
                    text: "No group members found."
                }, { quoted: msg });
            }

            const note = args.join(" ").trim();
            const plan = P.chunkMentions(participants);
            for (let i = 0; i < plan.chunks.length; i++) {
                const chunk = plan.chunks[i];
                const head = i === 0 ? (note ? `📣 ${note}` : "📣 Tagging everyone:") : "📣";
                const text = `${head}\n\n${chunk.map(jid => "@" + jid.split("@")[0]).join(" ")}`;
                await sock.sendMessage(sender, { text, mentions: chunk }, { quoted: msg });
                if (i < plan.chunks.length - 1) await P.sleep(P.nextChunkDelayMs());
            }
        } catch (error) {
            console.error("[tagall] Error:", error);
            await sock.sendMessage(sender, {
                text: "Could not tag the members. Please try again."
            }, { quoted: msg });
        }
    }
};
