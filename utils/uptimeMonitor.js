// uptimeMonitor.js — down/recovery alerts for the session site and
// the bot's own public health endpoint.
//
// Checks every UPTIME_INTERVAL_MS (default 5 min). A target is "down"
// after 2 consecutive failures; one alert is sent to the main group
// on down and one on recovery — never repeated spam. State persists
// in utils/uptimeState.json so restarts do not re-alert.
// Note: if the bot process itself dies it cannot alert; this covers
// the site and the HTTP layer while the bot is running.
const fs = require("node:fs");
const path = require("node:path");
const { getMainGroupJid } = require("./mainGroup");

const STATE_PATH = process.env.UPTIME_STATE_PATH || path.join(__dirname, "uptimeState.json");
const INTERVAL_MS = Math.max(60000, Number(process.env.UPTIME_INTERVAL_MS || 300000));
const FAILS_TO_DOWN = 2;

function targets() {
    const raw = String(process.env.UPTIME_TARGETS || "").trim();
    if (raw) {
        return raw.split(",").map((s) => s.trim()).filter(Boolean)
            .map((u) => ({ name: u.replace(/^https?:\/\//, "").split("/")[0], url: u }));
    }
    const list = [{ name: "session site", url: process.env.UPTIME_SITE_URL || "https://getbotsession.vercel.app/" }];
    if (process.env.UPTIME_BOT_URL) list.push({ name: "bot health", url: process.env.UPTIME_BOT_URL });
    return list;
}

function readState() {
    try { return JSON.parse(fs.readFileSync(STATE_PATH, "utf8")) || {}; } catch (_e) { return {}; }
}
function writeState(s) {
    try {
        fs.writeFileSync(`${STATE_PATH}.tmp`, JSON.stringify(s));
        fs.renameSync(`${STATE_PATH}.tmp`, STATE_PATH);
    } catch (_e) {}
}

let sockRef = null;
let timer = null;

async function checkOne(t, fetchFn) {
    try {
        const res = await (fetchFn || fetch)(t.url, { method: "GET", signal: AbortSignal.timeout(15000), redirect: "follow" });
        return res.status >= 200 && res.status < 400;
    } catch (_e) { return false; }
}

// One full check round. Returns list of alert texts sent (for tests).
async function runChecks(fetchFn) {
    const state = readState();
    const alerts = [];
    for (const t of targets()) {
        const ok = await checkOne(t, fetchFn);
        const cur = state[t.url] || { down: false, fails: 0, since: null };
        if (ok) {
            if (cur.down) {
                const mins = cur.since ? Math.max(1, Math.round((Date.now() - cur.since) / 60000)) : null;
                alerts.push(`✅ *${t.name} is back up*${mins ? `\nWas down ~${mins} min` : ""}`);
            }
            state[t.url] = { down: false, fails: 0, since: null, lastOk: Date.now() };
        } else {
            cur.fails = (cur.fails || 0) + 1;
            if (!cur.down && cur.fails >= FAILS_TO_DOWN) {
                cur.down = true;
                cur.since = Date.now();
                alerts.push(`🔴 *${t.name} is DOWN*\n${t.url}\nFailed ${cur.fails} checks in a row.`);
            }
            state[t.url] = cur;
        }
    }
    writeState(state);
    if (alerts.length && sockRef) {
        const jid = getMainGroupJid();
        if (jid) {
            for (const text of alerts) {
                try { await sockRef.sendMessage(jid, { text }); }
                catch (e) { console.error("[uptime] alert send failed:", e.message); }
            }
        }
    }
    return alerts;
}

function startUptimeMonitor(sock) {
    sockRef = sock;
    if (timer) return;
    if (String(process.env.UPTIME_MONITOR || "on").toLowerCase() === "off") return;
    // First check after 1 minute (let the bot settle), then interval.
    setTimeout(() => { runChecks().catch((e) => console.error("[uptime]", e.message)); }, 60000);
    timer = setInterval(() => { runChecks().catch((e) => console.error("[uptime]", e.message)); }, INTERVAL_MS);
    if (timer.unref) timer.unref();
    console.log(`[uptime] monitor on, every ${Math.round(INTERVAL_MS / 1000)}s, targets: ${targets().map((t) => t.name).join(", ")}`);
}

module.exports = { startUptimeMonitor, runChecks, targets, _setSock: (s) => { sockRef = s; } };
