// .autoupdate on/off — owner only. When ON, the bot pulls new repo
// commits itself (safe code files only, syntax-checked, backed up) and
// restarts. When OFF, repo updates only send a notification.
// Usage: .autoupdate on | off | now | status
const B = require("../utils/bigPack");
const AU = require("../utils/autoUpdate");

module.exports = B.safe("autoupdate", "Auto-update from GitHub repo on/off (owner only). Usage: .autoupdate on/off/now/status", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const arg = String((args || [])[0] || "status").toLowerCase();

    if (arg === "off") {
        AU.setEnabled(false);
        return B.send(sock, msg, sender, "Auto-update OFF. Repo updates will only send a notification.");
    }
    if (arg === "status") {
        const s = AU.status();
        return B.send(sock, msg, sender,
            `Auto-update: ${s.enabled ? "ON" : "OFF"}\n` +
            `Last applied: ${s.lastAppliedSha ? s.lastAppliedSha.slice(0, 7) : "none"}\n` +
            `Last result: ${s.lastResult || "never checked"}\n\n` +
            "Usage: .autoupdate on/off/now");
    }
    if (arg === "on" || arg === "now") {
        if (arg === "on") AU.setEnabled(true);
        await B.send(sock, msg, sender, arg === "on"
            ? "Auto-update ON. Checking the repo now..."
            : "Checking the repo for updates...");
        try {
            const r = await AU.pullUpdate({ force: arg === "now" });
            if (r.updated) {
                await B.send(sock, msg, sender,
                    `Update pulled: ${r.changed.length} file(s) changed (v${r.version || "?"}). Restarting...`);
                return AU.notifyAndRestart(sock, r.version);
            }
            const why = {
                "up-to-date": "Already up to date. No restart needed.",
                "baseline": "Already on the latest version. Future repo updates will pull automatically.",
                "no-changes": "Repo checked, no file changes. No restart needed.",
                "repo-check-failed": "Repo check failed" + (r.error ? " (" + r.error + ")" : "") + ". Nothing changed.",
                "disabled": "Auto-update is OFF. Turn it on with .autoupdate on",
            }[r.reason] || ("Checked: " + r.reason);
            return B.send(sock, msg, sender, why);
        } catch (e) {
            return B.send(sock, msg, sender, "Auto-update failed, nothing applied: " + String(e && e.message).slice(0, 400));
        }
    }
    return B.send(sock, msg, sender, "Usage: .autoupdate on/off/now/status");
});
