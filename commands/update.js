// .update — owner only. HONEST: no self-update from chat. The bot has no
// repo credentials and pulling/running new code from a WhatsApp message is
// a security hole, so this reports the running version, checks the public
// repo for a newer commit/version, and explains the real update route.
// To notify the group right now (even before a version bump): .forceupdate
const fs = require("node:fs");
const _path = require("node:path");
const B = require("../utils/bigPack");
const { checkRepoUpdate, readVersion, REPO_URL } = require("../utils/updateNotify");

module.exports = B.safe("update", "Show version, check repo for updates (owner only). Usage: .update", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const version = readVersion().version;
    let cmdCount = "?";
    try { cmdCount = fs.readdirSync(__dirname).filter((f) => f.endsWith(".js")).length; } catch (_e) {}
    const upMin = Math.floor(process.uptime() / 60);
    const repo = await checkRepoUpdate();
    let repoLine;
    if (repo.ok) {
        repoLine = `📦 Repo latest: ${repo.shortSha}${repo.message ? ` — ${repo.message}` : ""}\n` +
            (repo.newerVersion
                ? `⬆️ *New version v${repo.repoVersion} is in the repo* (running v${version}) — deploy it to go live.`
                : "Repo version matches the running bot. New commits are announced automatically.");
    } else {
        repoLine = `📦 Repo check failed right now (${repo.error}).`;
    }

    return B.send(sock, msg, sender,
        "🔄 *Update — the honest truth*\n\n" +
        `Currently running: version *${version}*, Node ${process.version}, ${cmdCount} command files, uptime ${upMin} min.\n` +
        repoLine + "\n\n" +
        "I can *not* update myself from chat, friend — the bot doesn't have the repo keys, " +
        "and downloading and running code from a WhatsApp message is a straight security risk.\n\n" +
        "*Notify the group now:* .forceupdate — sends the update notification immediately, even before a version bump.\n\n" +
        "*The right way to deploy new code:*\n" +
        "1. Review/test the new code first\n" +
        "2. Deploy/upload it on the host (Bot-Hosting)\n" +
        "3. Then run .restart so the new code loads\n" +
        "4. Confirm with .ping that the bot is back\n\n" + REPO_URL);
});
