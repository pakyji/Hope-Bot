// .forceupdate — owner only. Sends the Hope Bot update notification to the
// community group immediately, even before/without a version bump and even
// if this version was already notified. Also checks the GitHub repo for the
// latest commit/version and includes it. Usage: .forceupdate [note]
const B = require("../utils/bigPack");
const { sendUpdateNotification } = require("../utils/updateNotify");
const { getMainGroupJid } = require("../utils/mainGroup");

module.exports = B.safe("forceupdate", "Force-send update notification now, even without a version bump (owner only). Usage: .forceupdate [note]", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const note = (args || []).join(" ").trim();
    const r = await sendUpdateNotification(sock, { force: true, checkRepo: true, customText: note || null });
    // If the command was typed inside the community group, the notification
    // itself is the confirmation — do not double-post.
    const group = getMainGroupJid();
    if (sender !== group) {
        const repoLine = r.repo && r.repo.ok
            ? `Repo checked: ${r.repo.shortSha}${r.repo.newerVersion ? `, new version v${r.repo.repoVersion} waiting in repo` : ""}.`
            : "Repo check failed, notification sent anyway.";
        await B.send(sock, msg, sender, `✅ Force update notification sent to the main group (v${r.version}).\n${repoLine}`);
    }
});
