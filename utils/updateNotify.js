// updateNotify.js — Hope Bot update notifications.
//
// Automatic notifications are OFF by default (owner order): the
// after-deploy "New features added" message, the repo-check
// "Please update the bot" message and the auto-update restart message
// are all silent unless UPDATE_NOTIFY=on is set in the environment.
// The repo check and auto-update pull still run; only the group
// messages are suppressed. Manual owner-only .forceupdate always
// sends, because the owner explicitly asked for it.
//
// Three routes, all English:
// 1. Version bump: after deploy, once per utils/version.json version,
//    notify the Hope Community group (only when UPDATE_NOTIFY=on).
// 2. Force update: .forceupdate (owner only) sends the notification
//    immediately, even before/without a version bump and even if this
//    version was already notified.
// 3. Repo check: periodically check github.com/pakyji/Hope-Bot for a new
//    commit (new feature/command pushed).
//
// Dedupe rule (fix for the duplicate v3.0.6 pair — "New features added"
// AND "Please update the bot" for the same version): ONE notification
// per version, total. Whichever route fires first claims the version:
// - already running repo version (or newer) -> never "Please update";
// - "Please update" sent for vX -> later deploy of vX stays silent;
// - "New features" sent for vX -> later commits of vX stay silent.
// Extra commits under the same version never re-notify; a version bump
// is required for the next notification. Only an explicit owner
// .forceupdate bypasses the dedupe.
const fs = require("fs");
const path = require("path");
const B = require("./bigPack");
const { getMainGroupJid } = require("./mainGroup");

const REPO = process.env.HOPE_BOT_REPO || "pakyji/Hope-Bot";
const REPO_URL = "https://github.com/" + REPO;
const REPO_CHECK_MS = Math.max(5 * 60 * 1000, Number(process.env.UPDATE_REPO_CHECK_MS) || 30 * 60 * 1000);

// Automatic update notifications: OFF unless explicitly enabled with
// UPDATE_NOTIFY=on (or 1/true/yes). Manual .forceupdate is unaffected.
function autoNotifyEnabled() {
    return /^(1|true|on|yes)$/i.test(String(process.env.UPDATE_NOTIFY || "").trim());
}

function readVersion() {
    try {
        const v = JSON.parse(fs.readFileSync(path.join(__dirname, "version.json"), "utf8"));
        return { version: String(v.version || "0"), features: Array.isArray(v.features) ? v.features : [] };
    } catch (e) { return { version: "0", features: [] }; }
}
function groupJid() {
    // Main group (.setmain) first, env group as fallback.
    return getMainGroupJid();
}
function commandCount() {
    try { return fs.readdirSync(path.join(__dirname, "..", "commands")).filter((f) => f.endsWith(".js")).length; }
    catch (e) { return null; }
}
function cmpSemver(a, b) {
    const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
    const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
    return 0;
}

async function fetchJson(url) {
    const res = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { "User-Agent": "Hope-Bot/1.0", Accept: "application/vnd.github+json" },
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
}

// Check the public repo: latest commit + repo version.json (if present).
// Never throws; returns { ok:false, error } when GitHub is unreachable.
async function checkRepoUpdate() {
    const local = readVersion();
    try {
        const commit = await fetchJson(`https://api.github.com/repos/${REPO}/commits/main`);
        let repoVersion = null;
        try {
            const v = await fetchJson(`https://raw.githubusercontent.com/${REPO}/main/utils/version.json`);
            if (v && v.version) repoVersion = String(v.version);
        } catch (e) { /* repo may not carry version.json; commit check still works */ }
        const sha = String(commit.sha || "");
        return {
            ok: true,
            sha,
            shortSha: sha.slice(0, 7),
            message: String((commit.commit && commit.commit.message) || "").split("\n")[0].slice(0, 140),
            date: (commit.commit && commit.commit.author && commit.commit.author.date) || null,
            repoVersion,
            localVersion: local.version,
            newerVersion: !!(repoVersion && cmpSemver(repoVersion, local.version) > 0),
            url: commit.html_url || REPO_URL,
        };
    } catch (e) {
        return { ok: false, error: e.message, localVersion: local.version, url: REPO_URL };
    }
}

function buildText(opts) {
    const o = opts || {};
    const local = readVersion();
    const version = (o.repo && o.repo.newerVersion) ? o.repo.repoVersion : local.version;
    // Before update (repo push / .forceupdate): tell owner to update + restart.
    // After update (new version deployed): short new-features message.
    const line = (o.repoOnly || o.force)
        ? "Please update the bot. Type .restart"
        : "New features added. Type .menu";
    let text = `🚀 *HOPE BOT UPDATE v${version}*\n${line}`;
    if (o.customText) text += "\n" + String(o.customText).slice(0, 300);
    return text;
}

// Serialize every notification path (startup hook, interval repo check,
// .forceupdate) so overlapping checks cannot both pass the dedupe guard.
let notifyChain = Promise.resolve();
function withNotifyLock(fn) {
    const run = notifyChain.then(fn, fn);
    notifyChain = run.then(() => {}, () => {});
    return run;
}

function markSeen(st, repo) {
    if (repo && repo.ok && repo.sha) { st.lastRepoSha = repo.sha; st.notifiedRepoSha = repo.sha; }
}

// Send the update notification to the Hope Community group.
// Explicit owner force (.forceupdate, force && !repoOnly) always sends.
// Every other route is deduped to one notification per version (see top).
function sendUpdateNotification(sock, opts) {
    return withNotifyLock(() => sendUpdateNotificationLocked(sock, opts || {}));
}

async function sendUpdateNotificationLocked(sock, o) {
    const local = readVersion();
    const st = B.bucket("updateNotify");
    const repo = o.repo !== undefined ? o.repo : (o.checkRepo === false ? null : await checkRepoUpdate());
    const explicitForce = !!o.force && !o.repoOnly;
    const displayVersion = (repo && repo.repoVersion) ? repo.repoVersion : local.version;
    if (!groupJid()) return { sent: false, reason: "no-group-jid-env", version: displayVersion, repo };

    // Automatic routes stay silent by default. Only an explicit owner
    // .forceupdate (explicitForce) sends without UPDATE_NOTIFY=on.
    // Mark the repo commit seen so the periodic check does not retry
    // the same commit forever; the version claim is left untouched.
    if (!explicitForce && !autoNotifyEnabled()) {
        markSeen(st, repo);
        B.saveState();
        console.log("[updateNotify] automatic notifications off, suppressed v" + displayVersion);
        return { sent: false, reason: "automatic-notifications-off", version: displayVersion, repo };
    }

    if (!explicitForce) {
        let reason = null;
        if (o.repoOnly) {
            // Repo route ("Please update"): only for a version we do not
            // already run, and only once for that version.
            if (repo && repo.repoVersion && cmpSemver(repo.repoVersion, local.version) <= 0) {
                reason = "already-running-version";
            } else if (st.notifiedUpdateVersion === displayVersion || st.notifiedVersion === displayVersion) {
                reason = "already-notified-version";
            } else if (repo && repo.sha && st.notifiedRepoSha === repo.sha && !repo.repoVersion) {
                reason = "already-notified-commit";
            }
        } else if (st.notifiedVersion === local.version || st.notifiedUpdateVersion === local.version) {
            // After-deploy route ("New features"): silent if this version
            // was already announced either way.
            reason = "already-notified-version";
        }
        if (reason) {
            markSeen(st, repo);
            B.saveState();
            console.log("[updateNotify] suppressed duplicate (" + reason + ") v" + displayVersion);
            return { sent: false, reason, version: displayVersion, repo };
        }
    }

    const text = buildText({ force: !!o.force, repoOnly: !!o.repoOnly, customText: o.customText, repo });
    await sock.sendMessage(groupJid(), { text });
    // Claim the version for BOTH routes so the other message never follows.
    if (o.repoOnly || explicitForce) st.notifiedUpdateVersion = displayVersion;
    if (!o.repoOnly && !explicitForce) st.notifiedVersion = local.version;
    if (!o.repoOnly && !explicitForce) st.notifiedUpdateVersion = local.version;
    markSeen(st, repo);
    st.lastForceAt = Date.now();
    B.saveState();
    console.log("[updateNotify] sent" + (o.force ? " (force)" : "") + (o.repoOnly ? " (repo)" : "") + " v" + displayVersion);
    return { sent: true, version: displayVersion, repo, text };
}

// Periodic repo check: a new commit on main = new feature/command pushed.
// Notification is deduped per version (see top); extra commits under an
// already-announced or already-running version stay silent.
// First ever check only records the baseline (no spam for old commits).
let repoCheckRunning = false;
async function repoCheckOnce(sock, repoOverride) {
    if (repoCheckRunning) return { ok: false, error: "check already running" };
    repoCheckRunning = true;
    try {
        const st = B.bucket("updateNotify");
        const repo = repoOverride || await checkRepoUpdate();
        if (!repo.ok || !repo.sha) return repo;
        if (!st.lastRepoSha) {
            st.lastRepoSha = repo.sha; st.notifiedRepoSha = repo.sha; B.saveState();
            console.log("[updateNotify] repo baseline " + repo.shortSha);
            return repo;
        }
        if (repo.sha !== st.lastRepoSha && repo.sha !== st.notifiedRepoSha) {
            // Auto-update ON: pull the new commit ourselves and restart.
            // Any failure falls back to the plain notification.
            let pulled = false;
            try {
                const AU = require("./autoUpdate");
                if (AU.isEnabled()) {
                    const r = await AU.pullUpdate({ repo });
                    if (r.updated) {
                        st.lastRepoSha = repo.sha; st.notifiedRepoSha = repo.sha;
                        // Claim the version before restarting so the
                        // after-deploy message does not duplicate this one.
                        const pulledVersion = r.version || repo.repoVersion;
                        if (pulledVersion) { st.notifiedVersion = pulledVersion; st.notifiedUpdateVersion = pulledVersion; }
                        B.saveState();
                        await AU.notifyAndRestart(sock, r.version);
                        pulled = true;
                    } else if (r.reason === "no-changes" || r.reason === "up-to-date") {
                        pulled = true; // nothing to apply, no notification spam
                    }
                }
            } catch (e) {
                console.error("[updateNotify] auto-update pull failed:", e.message);
            }
            if (!pulled) await sendUpdateNotification(sock, { force: true, repoOnly: true, repo });
        } else {
            st.lastRepoSha = repo.sha; B.saveState();
        }
        return repo;
    } catch (e) {
        console.error("[updateNotify] repo check failed:", e.message);
        return { ok: false, error: e.message };
    } finally {
        repoCheckRunning = false;
    }
}

function hookUpdateNotify(sock) {
    if (sock.__updateNotifyHooked) return; sock.__updateNotifyHooked = true;
    setTimeout(async () => {
        try { await sendUpdateNotification(sock, { checkRepo: true }); }
        catch (e) { console.error("[updateNotify] failed:", e.message); }
        try { await repoCheckOnce(sock); } catch (e) {}
    }, 25000);
    const timer = setInterval(() => { repoCheckOnce(sock).catch(() => {}); }, REPO_CHECK_MS);
    if (timer.unref) timer.unref();
}

module.exports = { hookUpdateNotify, sendUpdateNotification, checkRepoUpdate, repoCheckOnce, readVersion, buildText, groupJid, autoNotifyEnabled, REPO, REPO_URL };
