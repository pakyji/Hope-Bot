// githubNotify.js — GitHub -> WhatsApp notifications.
//
// A GitHub App (or repo webhook) POSTs events to /github-webhook on
// the bot server. Every delivery is verified with the
// X-Hub-Signature-256 HMAC against env GITHUB_WEBHOOK_SECRET
// (timing-safe compare). When the secret is not set the endpoint is
// disabled (503) — it is never an open relay.
//
// Verified events are sent as short English messages to the main
// group (see utils/mainGroup.js). Owner controls:
//   .githubnotify on | off | status | test
// The on/off choice persists in utils/githubNotify.json.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { getMainGroupJid } = require("./mainGroup");

const STATE_PATH = process.env.GITHUB_NOTIFY_STATE_PATH || path.join(__dirname, "githubNotify.json");
const MAX_SEEN_DELIVERIES = 500;
const seenDeliveries = new Set();
const seenOrder = [];

function readState() {
    try {
        const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
        if (s && typeof s.enabled === "boolean") return { enabled: s.enabled };
    } catch (_e) {}
    return { enabled: true };
}

function isEnabled() {
    return readState().enabled;
}

function setEnabled(enabled) {
    const data = { enabled: Boolean(enabled), updatedAt: new Date().toISOString() };
    fs.writeFileSync(`${STATE_PATH}.tmp`, JSON.stringify(data));
    fs.renameSync(`${STATE_PATH}.tmp`, STATE_PATH);
    return data;
}

function webhookSecret() {
    return String(process.env.GITHUB_WEBHOOK_SECRET || "").trim();
}

function isConfigured() {
    return Boolean(webhookSecret());
}

// Timing-safe check of GitHub's X-Hub-Signature-256 header
// ("sha256=<hex hmac of the raw body>").
function signatureOk(rawBody, header) {
    const secret = webhookSecret();
    if (!secret || !header) return false;
    const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
    const got = String(header).trim();
    if (got.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

function rememberDelivery(id) {
    if (!id) return false;
    if (seenDeliveries.has(id)) return true;
    seenDeliveries.add(id);
    seenOrder.push(id);
    if (seenOrder.length > MAX_SEEN_DELIVERIES) {
        seenDeliveries.delete(seenOrder.shift());
    }
    return false;
}

function repoName(p) {
    return (p && p.repository && p.repository.full_name) || "GitHub";
}

function actorName(p) {
    return (p && p.sender && p.sender.login) || "someone";
}

function cleanTitle(t) {
    return String(t || "").replace(/\s+/g, " ").trim().slice(0, 200);
}

// Returns the WhatsApp text for an event, or null when the event
// should not be relayed (unsupported action, ping, marketplace…).
function formatEvent(event, p) {
    p = p && typeof p === "object" ? p : {};
    const repo = repoName(p);
    const who = actorName(p);
    const action = String(p.action || "");

    if (event === "issues" && ["opened", "closed", "reopened"].includes(action)) {
        const i = p.issue || {};
        const icon = action === "opened" ? "🐛" : action === "closed" ? "✅" : "🔁";
        return `${icon} *${repo}* issue ${action} #${i.number || ""}\n${cleanTitle(i.title)}\nby ${who}\n${i.html_url || ""}`.trim();
    }
    if (event === "pull_request" && ["opened", "closed", "reopened"].includes(action)) {
        const pr = p.pull_request || {};
        const merged = action === "closed" && pr.merged;
        const label = merged ? "merged" : action;
        const icon = merged ? "🎉" : action === "opened" ? "🔀" : action === "closed" ? "✅" : "🔁";
        return `${icon} *${repo}* pull request ${label} #${pr.number || ""}\n${cleanTitle(pr.title)}\nby ${who}\n${pr.html_url || ""}`.trim();
    }
    if (event === "release" && action === "published") {
        const r = p.release || {};
        return `🚀 *${repo}* release ${cleanTitle(r.tag_name || r.name)}\n${cleanTitle(r.name)}\nby ${who}\n${r.html_url || ""}`.trim();
    }
    if (event === "push") {
        const commits = Array.isArray(p.commits) ? p.commits : [];
        if (!commits.length) return null;
        const branch = String(p.ref || "").replace(/^refs\/heads\//, "");
        const lines = commits.slice(0, 3).map((c) => `• ${cleanTitle(String(c.message || "").split("\n")[0]).slice(0, 100)}`);
        const more = commits.length > 3 ? `\n…and ${commits.length - 3} more` : "";
        return `⬆️ *${repo}* push to ${branch} (${commits.length} commit${commits.length === 1 ? "" : "s"})\n${lines.join("\n")}${more}\nby ${who}\n${p.compare || ""}`.trim();
    }
    if (event === "discussion" && action === "created") {
        const d = p.discussion || {};
        return `💬 *${repo}* new discussion #${d.number || ""}\n${cleanTitle(d.title)}\nby ${who}\n${d.html_url || ""}`.trim();
    }
    if (event === "watch" && action === "started") {
        const stars = p.repository && p.repository.stargazers_count;
        return `⭐ *${repo}* new star\nby ${who}${stars != null ? `\nTotal stars: ${stars}` : ""}\n${(p.repository && p.repository.html_url) || ""}`.trim();
    }
    if (event === "fork") {
        const f = p.forkee || {};
        return `🍴 *${repo}* forked\nby ${who}\n${f.html_url || ""}`.trim();
    }
    if (event === "sponsorship") {
        const s = p.sponsorship || {};
        const tier = s.tier || {};
        const sponsor = s.privacy_level === "private" ? "a private sponsor"
            : (s.sponsor && s.sponsor.login) || who;
        const amount = tier.monthly_price_in_dollars != null ? `$${tier.monthly_price_in_dollars}/month` : "";
        const tierName = cleanTitle(tier.name || "");
        const detail = [tierName, amount].filter(Boolean).join(" · ");
        if (action === "created") return `♥ *New sponsor!*\n${sponsor}${detail ? `\n${detail}` : ""}`.trim();
        if (action === "cancelled") return `💔 *Sponsorship cancelled*\n${sponsor}${detail ? `\n${detail}` : ""}`.trim();
        if (action === "tier_changed" || action === "pending_tier_change") return `♥ *Sponsor tier changed*\n${sponsor}${detail ? `\nNow: ${detail}` : ""}`.trim();
        if (action === "pending_cancellation") return `⚠️ *Sponsorship ending soon*\n${sponsor}${detail ? `\n${detail}` : ""}`.trim();
        if (action === "edited") return `♥ *Sponsorship updated*\n${sponsor}${detail ? `\n${detail}` : ""}`.trim();
        return null;
    }
    if (event === "marketplace_purchase") {
        const m = p.marketplace_purchase || {};
        const plan = m.plan || {};
        const account = (m.account && m.account.login) || who;
        const price = plan.monthly_price_in_cents ? `$${(plan.monthly_price_in_cents / 100).toFixed(2)}/month`
            : plan.yearly_price_in_cents ? `$${(plan.yearly_price_in_cents / 100).toFixed(2)}/year` : "Free";
        const detail = [cleanTitle(plan.name || ""), price].filter(Boolean).join(" · ");
        if (action === "purchased") return `🛒 *Marketplace install!*\n${account}${detail ? `\n${detail}` : ""}`.trim();
        if (action === "cancelled") return `🛒 *Marketplace uninstall*\n${account}${detail ? `\n${detail}` : ""}`.trim();
        if (action === "changed" || action === "pending_change") return `🛒 *Marketplace plan changed*\n${account}${detail ? `\n${detail}` : ""}`.trim();
        if (action === "pending_change_cancelled") return `🛒 *Marketplace pending change cancelled*\n${account}`.trim();
        return null;
    }
    return null;
}

const SAMPLE_TEXT = "🐙 *GitHub notifications test*\nThis is how issue, pull request, release, push and discussion alerts will look here.";

// Handle one webhook delivery. `rawBody` must be the exact request
// body bytes/string (signature is computed over it). Returns
// {code, body} for the HTTP layer.
async function handleGithubWebhook({ headers, rawBody, sock }) {
    if (!isConfigured()) return { code: 503, body: { ok: false, error: "github webhook not configured" } };
    headers = headers || {};
    if (!signatureOk(rawBody, headers["x-hub-signature-256"])) {
        return { code: 401, body: { ok: false, error: "bad signature" } };
    }
    let payload;
    try {
        payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "{}"));
    } catch (_e) {
        return { code: 400, body: { ok: false, error: "bad json" } };
    }
    const event = String(headers["x-github-event"] || "");
    const delivery = String(headers["x-github-delivery"] || "");
    if (rememberDelivery(delivery)) return { code: 200, body: { ok: true, duplicate: true } };

    if (event === "ping") return { code: 200, body: { ok: true, pong: true } };
    if (!isEnabled()) return { code: 200, body: { ok: true, skipped: "disabled" } };

    const text = formatEvent(event, payload);
    if (!text) return { code: 200, body: { ok: true, skipped: "event" } };
    if (!sock) return { code: 503, body: { ok: false, error: "whatsapp not connected" } };
    const jid = getMainGroupJid();
    if (!jid) return { code: 503, body: { ok: false, error: "no main group set" } };
    await sock.sendMessage(jid, { text: text.slice(0, 1000) });
    return { code: 200, body: { ok: true, sent: true } };
}

module.exports = {
    handleGithubWebhook,
    formatEvent,
    signatureOk,
    isEnabled,
    setEnabled,
    isConfigured,
    SAMPLE_TEXT,
    STATE_PATH,
    _resetSeen: () => { seenDeliveries.clear(); seenOrder.length = 0; },
};
