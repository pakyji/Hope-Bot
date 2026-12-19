// .broadcast <text> — owner only: send one message to every group the bot
// participates in (sock.groupFetchAllParticipating), capped, with a report.
const B = require("../utils/bigPack");
const P = require("../utils/protect-broadcast");

const MAX_GROUPS = 20;      // hard cap per broadcast (spam/ban safety)
const MAX_TEXT = 2000;      // characters
const _DELAY_MS = 700;       // pause between groups

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = B.safe(
    "broadcast",
    "Owner only: message all groups. Usage: .broadcast <text>",
    async (sock, msg, sender, args) => {
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const text = args.join(" ").trim();
        if (!text) {
            return B.send(sock, msg, sender,
                `Usage: .broadcast <message>\nThis message will go to all of the bot's groups (max ${MAX_GROUPS} groups, ${MAX_TEXT} characters).`);
        }
        if (text.length > MAX_TEXT) {
            return B.send(sock, msg, sender, `❌ The message is too long (max ${MAX_TEXT} characters).`);
        }
        if (typeof sock.groupFetchAllParticipating !== "function") {
            return B.send(sock, msg, sender, "❌ Broadcast is not available right now (the group list could not be loaded).");
        }

        let groups;
        try {
            const all = await sock.groupFetchAllParticipating();
            groups = Object.keys(all || {}).filter((jid) => String(jid).endsWith("@g.us"));
        } catch (_e) {
            return B.send(sock, msg, sender, "❌ The group list could not be loaded, please try again in a little while.");
        }
        if (!groups.length) {
            return B.send(sock, msg, sender, "ℹ️ The bot is not in any group right now, so the broadcast was not sent anywhere.");
        }

        const plan = P.planBroadcast(groups);
        const targets = plan.targets;
        const skipped = groups.length - targets.length;
        const gate = P.tryAcquireBroadcast(targets.length);
        if (!gate.allowed) return B.send(sock, msg, sender, P.denialMessage(gate));
        await B.send(sock, msg, sender,
            `📢 Sending the broadcast to ${targets.length} group(s)${skipped ? ` (${skipped} will be skipped due to the cap)` : ""}...`);

        const body = `📢 *Broadcast*\n\n${text}`;
        let sent = 0, failed = 0;
        for (let i = 0; i < targets.length; i++) {
            try {
                await sock.sendMessage(targets[i], { text: body });
                sent++;
            } catch (_e) {
                failed++;
            }
            if (i < targets.length - 1) await sleep(P.nextBroadcastDelayMs(i));
        }

        if (failed) P.releaseBroadcast(failed);
        return B.send(sock, msg, sender,
            `✅ Broadcast done.\n📤 Sent: ${sent}/${targets.length} groups` +
            (failed ? `\n❌ Fail: ${failed}` : "") +
            (skipped ? `\n⏭️ Skipped due to the cap (${MAX_GROUPS}): ${skipped}` : ""));
    }
);
