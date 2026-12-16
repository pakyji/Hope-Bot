// updateNotify.js — Hope Bot update notifications.
//
// Three routes, all English:
// 1. Version bump: after deploy, once per utils/version.json version,
//    notify the Hope Community group (original behaviour).
// 2. Force update: .forceupdate (owner only) sends the notification
//    immediately, even before/without a version bump and even if this
//    version was already notified.
// 3. Repo check: periodically check github.com/pakyji/Hope-Bot for a new
//    commit (new feature/command pushed). A new commit triggers a
//    notification once per commit, even if the version was not bumped.
const fs = require("fs");
const path = require("path");
const B = require("./bigPack");

const REPO = process.env.HOPE_BOT_REPO || "pakyji/Hope-Bot";
const REPO_URL = "https://github.com/" + REPO;
const REPO_CHECK_MS = Math.max(5 * 60 * 1000, Number(process.env.UPDATE_REPO_CHECK_MS) || 30 * 60 * 1000);

function readVersion() {
    try {
        const v = JSON.parse(fs.readFileSync(path.join(__dirname, "version.json"), "utf8"));
        return { version: String(v.version || "0"), features: Array.isArray(v.features) ? v.features : [] };
    } catch (e) { return { version: "0", features: [] }; }
}
function groupJid() {
    return process.env.HOPE_GROUP_JID || "";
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

// Send the update notification to the Hope Community group.
// force=true ignores the once-per-version guard (works before a version bump).
async function sendUpdateNotification(sock, opts) {
    const o = opts || {};
    const local = readVersion();
    const st = B.bucket("updateNotify");
    if (!o.force && !o.repoOnly && st.notifiedVersion === local.version) {
        return { sent: false, reason: "already-notified", version: local.version };
    }
    if (!groupJid()) return { sent: false, reason: "no-group-jid-env", version: local.version };
    const repo = o.repo !== undefined ? o.repo : (o.checkRepo === false ? null : await checkRepoUpdate());
    const text = buildText({ force: !!o.force, repoOnly: !!o.repoOnly, customText: o.customText, repo });
    await sock.sendMessage(groupJid(), { text });
    if (!o.repoOnly) st.notifiedVersion = local.version;
    if (repo && repo.ok && repo.sha) { st.lastRepoSha = repo.sha; st.notifiedRepoSha = repo.sha; }
    st.lastForceAt = Date.now();
    B.saveState();
    console.log("[updateNotify] sent" + (o.force ? " (force)" : "") + (o.repoOnly ? " (repo)" : "") + " v" + local.version);
    return { sent: true, version: local.version, repo, text };
}

// Periodic repo check: a new commit on main = new feature/command pushed.
// Notify once per commit, even when the version number was not bumped.
// First ever check only records the baseline (no spam for old commits).
async function repoCheckOnce(sock) {
    try {
        const st = B.bucket("updateNotify");
        const repo = await checkRepoUpdate();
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
                        st.lastRepoSha = repo.sha; st.notifiedRepoSha = repo.sha; B.saveState();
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

module.exports = { hookUpdateNotify, sendUpdateNotification, checkRepoUpdate, repoCheckOnce, readVersion, buildText, groupJid, REPO, REPO_URL };
