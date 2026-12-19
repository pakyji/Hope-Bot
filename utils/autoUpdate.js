// autoUpdate.js — Hope Bot self-update from the GitHub repo.
//
// .autoupdate on  -> every repo check (see updateNotify, 30 min) a new
//                    commit on main is pulled automatically: only SAFE
//                    code files, syntax-checked, backed up, applied
//                    atomically with rollback, then the process restarts
//                    so the host supervisor loads the new code.
// .autoupdate off -> no pull. Automatic update notifications are off
//                    by default either way (UPDATE_NOTIFY=on enables).
//
// Safety rules (never relaxed):
// - Allowlist only: commands/*.js, utils/*.js, utils/version.json and
//   root-level *.js. Auth/session, cookies, .env*, settings/state JSON,
//   node_modules, assets and Gist plugins (commands/plugins/) are NEVER
//   touched, so a pull cannot wipe the WhatsApp session or installed
//   Gist plugins. Gist installs never trigger an update either.
// - Every JS file is compile-checked (vm.Script) and version.json is
//   JSON-parsed BEFORE anything is written. One bad file = no update.
// - Changed files are backed up to .autoupdate-backup/<sha>/ first; if
//   any write fails, originals are restored (rollback).
// - Files deleted in the repo are NOT deleted locally (safe side).
// - package.json is not pulled (new deps still need a manual deploy).
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const B = require("./bigPack");

const ROOT = path.join(__dirname, "..");
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 600;

function state() { return B.bucket("autoUpdate"); }
function isEnabled() { return state().enabled === true; }
function setEnabled(on) {
    const st = state();
    st.enabled = !!on;
    B.saveState();
    return st.enabled;
}
function status() {
    const st = state();
    return {
        enabled: st.enabled === true,
        lastAppliedSha: st.lastAppliedSha || null,
        lastCheckAt: st.lastCheckAt || null,
        lastResult: st.lastResult || null,
    };
}

function isSafePath(p) {
    if (typeof p !== "string" || p.includes("..") || p.startsWith("/") || p.includes("\\")) return false;
    if (/^commands\/[A-Za-z0-9_-]+\.js$/.test(p)) return true;
    if (/^utils\/[A-Za-z0-9_-]+\.js$/.test(p)) return true;
    if (p === "utils/version.json") return true;
    if (/^[A-Za-z0-9_-]+\.js$/.test(p)) return true; // root-level code only
    return false;
}

function validateFile(p, content) {
    if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) throw new Error(`${p} too large`);
    if (p.endsWith(".js")) new vm.Script(content, { filename: p }); // compile only, never runs
    if (p.endsWith(".json")) JSON.parse(content);
}

// Apply already-validated files under root with backup + rollback.
// files: [{ path, content }]. Returns list of changed paths.
function applyFiles(root, files, backupTag) {
    const changed = [];
    for (const f of files) {
        if (!isSafePath(f.path)) throw new Error(`unsafe path refused: ${f.path}`);
        const dest = path.join(root, f.path); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
        let current = null;
        try { current = fs.readFileSync(dest, "utf8"); } catch (_e) {}
        if (current !== f.content) changed.push({ ...f, dest, current });
    }
    if (!changed.length) return [];
    const backupDir = path.join(root, ".autoupdate-backup", String(backupTag || Date.now()).slice(0, 40)); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    const written = [];
    try {
        for (const c of changed) {
            if (c.current !== null) {
                const bp = path.join(backupDir, c.path); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
                fs.mkdirSync(path.dirname(bp), { recursive: true });
                fs.writeFileSync(bp, c.current);
            }
            fs.mkdirSync(path.dirname(c.dest), { recursive: true });
            const tmp = `${c.dest}.autoupdate-tmp`;
            fs.writeFileSync(tmp, c.content);
            fs.renameSync(tmp, c.dest);
            written.push(c);
        }
    } catch (e) {
        // Rollback: restore originals, remove newly created files.
        for (const c of written) {
            try {
                if (c.current === null) fs.unlinkSync(c.dest);
                else fs.writeFileSync(c.dest, c.current);
            } catch (_e2) {}
        }
        throw e;
    }
    return changed.map((c) => c.path);
}

async function fetchText(url) {
    const res = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        headers: { "User-Agent": "Hope-Bot/1.0", Accept: "application/vnd.github+json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.split("/").slice(-2).join("/")}`);
    return res.text();
}

// Pull the latest repo commit if it is new. opts: { force, fetchText,
// checkRepo, root, stateObj } — injectable for tests.
// Returns { updated, reason, sha, version, changed }.
async function pullUpdate(opts) {
    const o = opts || {};
    const st = o.stateObj || state();
    const root = o.root || ROOT;
    const getText = o.fetchText || fetchText;
    if (!o.force && st.enabled !== true) return { updated: false, reason: "disabled" };

    const UN = require("./updateNotify");
    const repo = o.repo || (o.checkRepo ? await o.checkRepo() : await UN.checkRepoUpdate());
    st.lastCheckAt = Date.now();
    if (!repo || !repo.ok || !repo.sha) {
        st.lastResult = "repo check failed";
        B.saveState();
        return { updated: false, reason: "repo-check-failed", error: repo && repo.error };
    }
    if (st.lastAppliedSha === repo.sha) {
        st.lastResult = `up to date ${repo.shortSha}`;
        B.saveState();
        return { updated: false, reason: "up-to-date", sha: repo.sha, version: repo.repoVersion || repo.localVersion };
    }
    // First enable with no newer version: record baseline, no pointless
    // pull+restart. A newer repo version (or .autoupdate now) pulls.
    if (!st.lastAppliedSha && !repo.newerVersion && !o.force) {
        st.lastAppliedSha = repo.sha;
        st.lastResult = `baseline ${repo.shortSha}`;
        B.saveState();
        return { updated: false, reason: "baseline", sha: repo.sha, version: repo.localVersion };
    }

    const tree = JSON.parse(await getText(`https://api.github.com/repos/${UN.REPO}/git/trees/${repo.sha}?recursive=1`));
    const entries = (tree.tree || []).filter((e) => e.type === "blob" && isSafePath(e.path));
    if (!entries.length) throw new Error("no safe files in repo tree");
    if (entries.length > MAX_FILES) throw new Error(`too many files: ${entries.length}`);

    const files = [];
    let total = 0;
    for (const e of entries) {
        if (e.size && e.size > MAX_FILE_BYTES) throw new Error(`${e.path} too large`);
        const content = await getText(`https://raw.githubusercontent.com/${UN.REPO}/${repo.sha}/${e.path}`);
        total += Buffer.byteLength(content, "utf8");
        if (total > MAX_TOTAL_BYTES) throw new Error("update too large");
        validateFile(e.path, content); // one bad file aborts the whole update
        files.push({ path: e.path, content });
    }

    const changed = applyFiles(root, files, repo.shortSha || repo.sha.slice(0, 7));
    st.lastAppliedSha = repo.sha;
    st.lastResult = changed.length ? `updated ${changed.length} files (${repo.shortSha})` : `no file changes ${repo.shortSha}`;
    B.saveState();
    console.log(`[autoUpdate] ${st.lastResult}`);
    return {
        updated: changed.length > 0,
        reason: changed.length ? "updated" : "no-changes",
        sha: repo.sha,
        version: repo.repoVersion || repo.localVersion,
        changed,
    };
}

// Flush state, then exit so the host restarts us with the new code.
// Same supervisor assumption as .restart. The group message is an
// automatic notification, so it stays silent unless UPDATE_NOTIFY=on
// (see updateNotify.autoNotifyEnabled); the restart always happens.
async function notifyAndRestart(sock, version) {
    try {
        const UN = require("./updateNotify");
        if (UN.autoNotifyEnabled()) {
            await sock.sendMessage(UN.groupJid(), {
                text: `🚀 *HOPE BOT UPDATE v${version || ""}*\nAuto-update done. Restarting... Type .menu in a minute.`,
            });
        } else {
            console.log("[autoUpdate] automatic notifications off, restarting silently");
        }
    } catch (e) { console.error("[autoUpdate] notify failed:", e.message); }
    B.saveState();
    setTimeout(() => process.exit(0), 2500);
}

module.exports = { isEnabled, setEnabled, status, isSafePath, validateFile, applyFiles, pullUpdate, notifyAndRestart };
