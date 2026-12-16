// .restart — owner only. Replies first, then exits after a short delay so
// the host (Bot-Hosting) supervisor restarts the process. If the bot was
// started manually (no supervisor), it will simply stay off until started
// again by hand — that is stated in the reply, not hidden.
const B = require("../utils/bigPack");

module.exports = B.safe("restart", "Restart the bot (owner only). Usage: .restart", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    await B.send(sock, msg, sender,
        "🔄 *Restarting, friend...*\n\n" +
        "The process is shutting down; the host (Bot-Hosting) will start it again. " +
        "It usually takes 10-30 seconds; then check with .ping.\n\n" +
        "⚠️ If the bot was started manually (without a host/supervisor), it will not come back — it will need to be started by hand.");
    // Give the reply time to flush before exiting.
    setTimeout(() => process.exit(0), 1500);
});
