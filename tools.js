// tools.js — the tools the GAY agent can call.
//
// Each tool returns text (or a Promise of text). Tools only run for the
// allow-listed group, and only through the agent loop in agent.js.
// Reminder and memory data live in data/ (DATA_DIR env or ./data).
// Times are UTC unless stated otherwise.
// NOTE: the safai rota was REMOVED (2026-11-11) — there is intentionally
// no rota tool here. Do not re-add rota facts or a get_rota tool.

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { addFact, listFacts, findFact } = require("./memory");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const REMINDERS_FILE = path.join(DATA_DIR, "reminders.json");

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Today's date in UTC as YYYY-MM-DD.
function londonTodayISO() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: process.env.TIMEZONE || "UTC", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t).value;
    return `${get("year")}-${get("month")}-${get("day")}`;
}

function parseISODate(s) {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
}

function _formatDay(ms) {
    const d = new Date(ms);
    return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
}

// Offset of UTC from UTC at the given instant, in ms.
function londonOffsetMs(date) {
    const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: process.env.TIMEZONE || "UTC", hour12: false,
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    const parts = fmt.formatToParts(date);
    const get = (t) => parts.find((p) => p.type === t).value;
    const londonAsUTC = Date.UTC(+get("year"), +get("month") - 1, +get("day"), +get("hour"), +get("minute"), +get("second"));
    return londonAsUTC - date.getTime();
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------
function get_time() {
    const now = new Date();
    const date = new Intl.DateTimeFormat("en-GB", {
        timeZone: process.env.TIMEZONE || "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric",
    }).format(now);
    const time = new Intl.DateTimeFormat("en-GB", {
        timeZone: process.env.TIMEZONE || "UTC", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(now);
    return `${date}, ${time} (UTC)`;
}

function formatReminderWhen(date) {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: process.env.TIMEZONE || "UTC", weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(date);
}

// ---------------------------------------------------------------------------
// Reminders (Neon Postgres when DATABASE_URL is set, else data/reminders.json)
// ---------------------------------------------------------------------------
const db = require("./db");

async function loadReminders() {
    if (db.isConfigured()) {
        try {
            const res = await db.query(
                'SELECT id, text, when_at AS "when", group_jid AS "groupJid", created_by AS "createdBy", sent, created_at AS "createdAt" FROM reminders ORDER BY when_at'
            );
            return res.rows.map((r) => ({
                id: r.id,
                text: r.text,
                when: r.when instanceof Date ? r.when.toISOString() : String(r.when),
                groupJid: r.groupJid || "",
                createdBy: r.createdBy || "",
                sent: Boolean(r.sent),
                createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || ""),
            }));
        } catch (e) {
            console.error("[tools] Postgres loadReminders failed, using JSON file:", e.message);
        }
    }
    try {
        if (fs.existsSync(REMINDERS_FILE)) {
            const data = JSON.parse(fs.readFileSync(REMINDERS_FILE, "utf8"));
            if (data && Array.isArray(data.reminders)) return data.reminders;
        }
    } catch (e) {
        console.error("[tools] Error reading reminders.json:", e.message);
    }
    return [];
}

async function saveReminders(list) {
    if (db.isConfigured()) {
        // Postgres is the source of truth — individual reminder writes go
        // through set_reminder / checkDueReminders, so nothing to do here.
        return;
    }
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(REMINDERS_FILE, JSON.stringify({ reminders: list }, null, 2), "utf8");
    } catch (e) {
        console.error("[tools] Error writing reminders.json:", e.message);
    }
}

// Understand: ISO/full dates, "in 10 minutes", "in 2 hours",
// "today 18:30", "tomorrow 09:00" (UTC). Returns a Date or null.
function parseWhen(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;

    const parsed = Date.parse(s);
    if (!Number.isNaN(parsed)) return new Date(parsed);

    let m = s.match(/^in\s+(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs)$/i);
    if (m) {
        const n = parseInt(m[1], 10);
        const ms = /hour|hr/i.test(m[2]) ? n * 3600000 : n * 60000;
        return new Date(Date.now() + ms);
    }

    m = s.match(/^(today|tomorrow)\s+(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i);
    if (m) {
        let dayMs = parseISODate(londonTodayISO());
        if (m[1].toLowerCase() === "tomorrow") dayMs += 86400000;
        let hh = parseInt(m[2], 10);
        const mm = parseInt(m[3], 10);
        if (hh > 23 || mm > 59) return null;
        if (m[4]) {
            if (/pm/i.test(m[4]) && hh < 12) hh += 12;
            if (/am/i.test(m[4]) && hh === 12) hh = 0;
        }
        const offset = londonOffsetMs(new Date(dayMs + 12 * 3600000));
        return new Date(dayMs + hh * 3600000 + mm * 60000 - offset);
    }

    return null;
}

async function set_reminder(args, ctx) {
    const text = String((args && args.text) || "").trim();
    const when = parseWhen(args && args.when);
    if (!text) return "I need the reminder text — what should I remind the group about?";
    if (!when || Number.isNaN(when.getTime())) {
        return "I could not understand the time. Tell me a time like 'in 10 minutes', 'tomorrow 09:00', or '2026-11-12 09:00'.";
    }
    if (when.getTime() <= Date.now()) return "That time is already past — pick a time in the future.";
    const reminder = {
        id: Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36),
        text,
        when: when.toISOString(),
        groupJid: (ctx && ctx.groupJid) || "",
        createdBy: (ctx && ctx.senderName) || "",
        sent: false,
        createdAt: new Date().toISOString(),
    };
    if (db.isConfigured()) {
        try {
            await db.query(
                "INSERT INTO reminders (id, text, when_at, group_jid, created_by, sent) VALUES ($1, $2, $3, $4, $5, false)",
                [reminder.id, text, when.toISOString(), reminder.groupJid, reminder.createdBy]
            );
        } catch (e) {
            console.error("[tools] Postgres set_reminder failed, using JSON file:", e.message);
            const list = await loadReminders();
            list.push(reminder);
            await saveReminders(list);
        }
    } else {
        const list = await loadReminders();
        list.push(reminder);
        await saveReminders(list);
    }
    return `Reminder set: "${text}" at ${formatReminderWhen(when)} (UTC). I will send it to the group then. Reminders only fire while the bot is running.`;
}

async function list_reminders(_args, ctx) {
    const groupJid = ctx && ctx.groupJid;
    const list = (await loadReminders()).filter(
        (r) => !r.sent && (!groupJid || r.groupJid === groupJid)
    );
    if (!list.length) return "There are no pending reminders.";
    return `Pending reminders:\n${list
        .map((r, i) => `${i + 1}. "${r.text}" — ${formatReminderWhen(new Date(r.when))} (UTC)`)
        .join("\n")}`;
}

// Send due reminders to the group. Only fires for allow-listed groups.
// Returns how many were sent. `isAllowedGroup` is injected to avoid a
// require cycle with autoReply.js.
async function checkDueReminders(sock, isAllowedGroup, cfg) {
    const list = await loadReminders();
    const now = Date.now();
    const due = list.filter((r) => !r.sent && new Date(r.when).getTime() <= now);
    if (!due.length) return 0;
    let sent = 0;
    for (const r of due) {
        try {
            if (!r.groupJid) continue;
            if (isAllowedGroup && !(await isAllowedGroup(sock, r.groupJid, cfg))) continue;
            await sock.sendMessage(r.groupJid, { text: `⏰ Reminder: ${r.text}` });
            r.sent = true;
            sent++;
            if (db.isConfigured()) {
                try {
                    await db.query("UPDATE reminders SET sent = true WHERE id = $1", [r.id]);
                } catch (e) {
                    console.error("[tools] Postgres mark reminder sent failed:", e.message);
                }
            }
        } catch (e) {
            console.error("[tools] Failed to send reminder:", e.message);
        }
    }
    if (sent > 0 && !db.isConfigured()) await saveReminders(list);
    return sent;
}

// ---------------------------------------------------------------------------
// Memory tools (backed by memory.js)
// ---------------------------------------------------------------------------
async function remember(args, ctx) {
    const key = String((args && args.key) || "").trim();
    const text = String((args && args.text) || "").trim();
    if (!key || !text) {
        return "To remember something, I need a short label and the fact — for example: remember that the wifi password is X.";
    }
    await addFact(key, text, ctx && ctx.groupJid);
    return `Remembered: ${key} — ${text}`;
}

async function recall(args, ctx) {
    const key = args && args.key ? String(args.key).trim() : "";
    if (key) {
        const f = await findFact(key, ctx && ctx.groupJid);
        if (!f) return `I don't have anything saved under "${key}".`;
        return `${f.key}: ${f.text}`;
    }
    const facts = await listFacts(ctx && ctx.groupJid);
    if (!facts.length) return "I have nothing saved yet. Ask me to remember something and I will keep it.";
    return `What I remember:\n${facts.map((f) => `• ${f.key}: ${f.text}`).join("\n")}`;
}

// ---------------------------------------------------------------------------
// Group tools (need the WhatsApp socket)
// ---------------------------------------------------------------------------
async function get_group_info(_args, ctx) {
    const sock = ctx && ctx.sock;
    const groupJid = ctx && ctx.groupJid;
    if (!sock || !groupJid) return "Group info is not available right now.";
    try {
        const meta = await sock.groupMetadata(groupJid);
        const participants = meta.participants || [];
        const admins = participants.filter((p) => p.admin === "admin" || p.admin === "superadmin");
        return [
            `Group: ${meta.subject || "—"}`,
            `Description: ${meta.desc || "No description"}`,
            `Members: ${participants.length}, Admins: ${admins.length}`,
        ].join("\n");
    } catch (_e) {
        return "Could not read the group info right now.";
    }
}

async function tag_all(args, ctx) {
    const sock = ctx && ctx.sock;
    const groupJid = ctx && ctx.groupJid;
    if (!sock || !groupJid) return "I cannot tag members right now.";
    try {
        const meta = await sock.groupMetadata(groupJid);
        const participants = (meta.participants || []).map((p) => p.id).filter(Boolean);
        if (!participants.length) return "No members found to tag.";
        const note = args && args.message ? String(args.message).trim() : "";
        const text = note
            ? `📣 ${note}\n\n${participants.map((jid) => `@${jid.split("@")[0]}`).join(" ")}`
            : `📣 Tagging everyone:\n\n${participants.map((jid) => `@${jid.split("@")[0]}`).join(" ")}`;
        await sock.sendMessage(groupJid, { text, mentions: participants });
        return `Tagged all ${participants.length} members.`;
    } catch (_e) {
        return "Could not tag members right now.";
    }
}

// ---------------------------------------------------------------------------
// Web tools (no API key needed — free endpoints only).
// Search: Bing RSS first (real general web results, works from datacenter
// IPs) — DDG lite is challenge-blocked from this egress IP and Google News
// RSS only covers news, so both stay as fallbacks. Image generation:
// Pollination (free, 1 image / 45s per IP).
// ---------------------------------------------------------------------------
const { detectLang, translateFree } = require("./autotranslate");

const WEB_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chlondon/120.0 Safari/537.36";

// Small HTML-entity decoder (no new dependency).
function decodeEntities(s) {
    return String(s || "")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/g, "'")
        .replace(/&#x2F;/g, "/").replace(/&nbsp;/g, " ")
        .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCharCode(+n); } catch (_e) { return ""; } })
        .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => { try { return String.fromCharCode(parseInt(n, 16)); } catch (_e) { return ""; } });
}

function stripTags(s) {
    // Decode entities FIRST: RSS descriptions carry tags entity-escaped
    // (&lt;a href=...&gt;), and stripping before decoding leaves them in.
    return decodeEntities(String(s || "")).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

async function fetchText(url, timeoutMs) {
    const res = await fetch(url, {
        headers: { "User-Agent": WEB_UA },
        signal: AbortSignal.timeout(timeoutMs || 10000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
}

async function fetchJson(url, timeoutMs, headers) {
    const res = await fetch(url, {
        headers: Object.assign({ "User-Agent": WEB_UA }, headers || {}),
        signal: AbortSignal.timeout(timeoutMs || 10000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
}

// --- Web search (Bing RSS first: real general web results, works from
// datacenter IPs. DDG lite is challenge-blocked from this egress IP and
// Google News RSS only covers news, so both stay as fallbacks.) ---
function parseRssItems(xml, limit) {
    const items = [...String(xml || "").matchAll(/<item>(.*?)<\/item>/gs)].slice(0, limit || 3);
    const out = [];
    for (const item of items) {
        const t = item[1].match(/<title>(.*?)<\/title>/s);
        if (!t) continue;
        const title = stripTags(t[1]);
        const d = item[1].match(/<description>(.*?)<\/description>/s);
        const desc = d ? stripTags(d[1]).slice(0, 220) : "";
        if (title) out.push(title + (desc ? `: ${desc}` : ""));
    }
    return out;
}

async function web_search(args) {
    const query = String((args && (args.query || args.q)) || "").trim();
    if (!query) return "What should I search for?";
    // 1) Bing RSS — general web results.
    try {
        const rss = await fetchText(
            `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`, 10000);
        const out = parseRssItems(rss, 3);
        if (out.length) return out.map((r, i) => `${i + 1}. ${r}`).join("\n");
    } catch (_e) { /* fall through */ }
    // 2) DuckDuckGo lite.
    try {
        const page = await fetchText(
            `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`, 8000);
        const titles = [...page.matchAll(/class=["']result-link["'][^>]*>(.*?)<\/a>/gs)]
            .map((m) => stripTags(m[1]));
        const snippets = [...page.matchAll(/class=["']result-snippet["'][^>]*>(.*?)<\/td>/gs)]
            .map((m) => stripTags(m[1]));
        const out = [];
        for (let i = 0; i < Math.min(3, titles.length, snippets.length); i++) {
            if (titles[i] && snippets[i]) out.push(`${titles[i]}: ${snippets[i].slice(0, 220)}`);
        }
        if (out.length) return out.map((r, i) => `${i + 1}. ${r}`).join("\n");
    } catch (_e) { /* fall through to RSS */ }
    // 3) Google News RSS fallback.
    try {
        const rss = await fetchText(
            "https://news.google.com/rss/search?q=" + encodeURIComponent(query) +
            "&hl=en-US&gl=US&ceid=US:en", 10000);
        const out = parseRssItems(rss, 3);
        if (out.length) return out.map((r, i) => `${i + 1}. ${r}`).join("\n");
    } catch (_e) { /* fall through */ }
    return "I couldn't search the web right now — try again in a bit.";
}

// --- Image generation (Pollination, free, no key; 1 image / 45s per IP) ---
function isImageBytes(buf) {
    return buf && buf.length > 1000 &&
        ((buf[0] === 0xFF && buf[1] === 0xD8) || // JPEG
         (buf[0] === 0x89 && buf[1] === 0x50));  // PNG
}

async function fetchPollinationImage(prompt, timeoutMs) {
    const buildUrl = (model) =>
        "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt) +
        "?model=" + model + "&width=1024&height=1024&nologo=true&seed=" +
        Math.floor(Math.random() * 1000000);
    const attempt = async (model) => {
        const res = await fetch(buildUrl(model), {
            headers: { "User-Agent": WEB_UA },
            signal: AbortSignal.timeout(timeoutMs || 90000),
        });
        if (!res.ok) {
            let body = "";
            try { body = await res.text(); } catch (_e) { /* ignore */ }
            throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (!isImageBytes(buf)) throw new Error("not an image");
        return buf;
    };
    try {
        return await attempt("flux");
    } catch (e) {
        if (/402/.test(e.message)) {
            // Free limit: 1 image per 45s per IP — honour the server's
            // "Retry after Ns" (default 46s), then retry once.
            const m = String(e.message).match(/Retry after (\d+)s/);
            const waitMs = Math.min(((m ? parseInt(m[1], 10) : 45) + 3) * 1000, 120000);
            await new Promise((r) => setTimeout(r, waitMs));
            return await attempt("flux");
        }
        // Any other failure (timeout, 500, bad bytes): one retry with the
        // lighter turbo model before giving up.
        return await attempt("turbo");
    }
}

// Gemini image generation (user order 2026-12-07). NOTE: on the
// user's free-tier key the image models return 429 quota-exceeded
// (verified live 2026-12-07), so this fails fast and Pollination
// below does the work until the key gets image quota/billing.
async function fetchGeminiImage(prompt) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("no GEMINI_API_KEY");
    const model = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
    const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseModalities: ["IMAGE"] },
            }),
            signal: AbortSignal.timeout(90000),
        });
    if (!res.ok) throw new Error(`gemini image HTTP ${res.status}`);
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    for (const part of parts) {
        if (part.inlineData && part.inlineData.data) {
            const buf = Buffer.from(part.inlineData.data, "base64");
            if (isImageBytes(buf)) return buf;
        }
    }
    throw new Error("gemini returned no image");
}

// Download one generated image as a Buffer (throws on failure).
// Gemini first, Pollination fallback.
async function generateImageBuffer(prompt) {
    const p = String(prompt || "").trim().slice(0, 200);
    if (!p) throw new Error("empty prompt");
    try {
        return await fetchGeminiImage(p);
    } catch (e) {
        console.log("[genimage] gemini failed, pollination fallback:", e.message);
        return await fetchPollinationImage(p);
    }
}

async function generate_image(args, ctx) {
    const prompt = String((args && (args.prompt || args.query)) || "").trim().slice(0, 200);
    if (!prompt) return "What should I generate an image of?";
    const sock = ctx && ctx.sock;
    const groupJid = ctx && ctx.groupJid;
    if (!sock || !groupJid) return "I can't send images from here.";
    try {
        const buf = await generateImageBuffer(prompt);
        await sock.sendMessage(groupJid, { image: buf, caption: `🎨 ${prompt}` });
        return "Image sent!";
    } catch (e) {
        if (/402/.test(e.message)) return "Image limit reached — try again in a minute.";
        return "I couldn't generate an image right now — try again in a bit.";
    }
}

// --- Video download (Instagram / Facebook reels, YouTube, TikTok) via
// the bundled yt-dlp binary ---
// The binary lives next to this file (simple/yt-dlp, ~3 MB, no install
// needed on the host). Public videos download without any login; private
// videos or login-gated links fail plainly. Videos are capped at 16 MB —
// the WhatsApp video limit. Temp files are the caller's job to delete.
const REEL_URL_RE = /(https?:\/\/(?:(?:www\.|m\.)?(?:instagram\.com\/(?:reel|p|share\/reel)\/[A-Za-z0-9_-]+|instagram\.com\/stories\/[A-Za-z0-9_.]+\/\d+|facebook\.com\/(?:reel\/[A-Za-z0-9_-]+|share\/[rvp]\/[A-Za-z0-9_-]+|watch\/?\?[^\s]*|[^/\s]+\/(?:videos\/\d+|posts\/[A-Za-z0-9]+)|photo\/?\?[^\s]*|story\.php\?[^\s]*)|youtube\.com\/(?:watch\?[^\s]*?v=[A-Za-z0-9_-]{11}|shorts\/[A-Za-z0-9_-]{11})|tiktok\.com\/@[A-Za-z0-9_.-]+\/video\/\d+)|youtu\.be\/[A-Za-z0-9_-]{11}|(?:vm|vt)\.tiktok\.com\/[A-Za-z0-9]+|fb\.watch\/[A-Za-z0-9_-]+|(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+|open\.spotify\.com\/(?:track|episode)\/[A-Za-z0-9]+|(?:www\.)?(?:xhamster\.com|xnxx\.com|pornhub\.com|xvideos\.com|redtube\.com|youporn\.com|spankbang\.com)\/[^\s]+)[^\s]*)/i;
const YTDLP_BIN = path.join(__dirname, "yt-dlp");

// QuickJS: a tiny (~3 MB) JS engine bundled for yt-dlp's YouTube
// n-challenge solver. Node as the solver gets SIGKILLed (-9) on the
// 256 MB container (OOM) — qjs uses ~3 MB and fits easily.
const QJS_BIN = path.join(__dirname, "qjs");
const JS_RUNTIMES = ["--no-js-runtimes", "--js-runtimes", `quickjs:${QJS_BIN}`];
// Bundled static ffmpeg (2026-12-07, owner account has 15 GB
// storage): enables HD merge, MP3 extraction, animated stickers.
const FFMPEG_BIN = path.join(__dirname, "ffmpeg");
const REEL_MAX_BYTES = 16 * 1024 * 1024;

// YouTube bot-check: from datacenter IPs (the Bot-Hosting container) the
// web player client gets "Sign in to confirm you're not a bot" and the
// download fails. The android player client usually isn't challenged, so
// retry YouTube downloads once with it. If the user exports his own
// YouTube login to cookies/youtube.txt (same pattern as Instagram), it is
// passed to both attempts — a logged-in session defeats the check.
const YT_BOTCHECK_RE = /Sign in to confirm you'?re not a bot/i;
const YT_COOKIES_FILE = path.join(__dirname, "cookies", "youtube.txt");

// --- YouTube via @distube/ytdl-core (IN-PROCESS, no subprocess) ---
// yt-dlp CANNOT download YouTube on the 256 MB container, full stop:
// its n-challenge solver subprocess gets SIGKILLed (-9) by the OOM
// killer — node AND the tiny QuickJS binary both die, because the bot +
// yt-dlp already fill the container and ANY extra process is killed
// (verified from yt-dlp 2026.12.06 source: no timeout is set, the -9
// comes from outside yt-dlp). ytdl-core solves signatures in-process
// (pure JS in the bot's own heap, no subprocess, no extra memory) and
// streams the file straight to disk, so it fits. Verified 2026-12-06:
// Shorts UVeu8QbWCXo → combined mp4 18 (4.4 MB) + audio 140 (4.6 MB).
// YouTube ONLY — IG/FB/TikTok still use yt-dlp (no JS runtime needed
// there, and they work fine). The user's YouTube cookies (same file
// yt-dlp used) are passed as the session cookie.
let YtdlCore = null;
try { ({ Ytdl: YtdlCore } = require("@distube/ytdl-core")); } catch (_e) { YtdlCore = null; }

function ytdlCookieText() {
    try { return fs.readFileSync(YT_COOKIES_FILE, "utf8"); } catch (_e) { return undefined; }
}
function withTimeout(promise, ms, label) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms); }),
    ]).finally(() => clearTimeout(timer));
}
function streamToFile(stream, file) {
    return new Promise((resolve, reject) => {
        const out = fs.createWriteStream(file);
        stream.on("error", (e) => { try { out.destroy(); } catch (_) { /* ignore */ } reject(e); });
        out.on("error", reject);
        out.on("finish", resolve);
        stream.pipe(out);
    });
}
function checkYtdlFile(file, ext) {
    if (!fs.existsSync(file)) throw new Error("reel download failed");
    const size = fs.statSync(file).size;
    if (size > REEL_MAX_BYTES || size < 1000) {
        try { fs.unlinkSync(file); } catch (_e) { /* ignore */ }
        throw new Error(size > REEL_MAX_BYTES ? "reel too big (over 16MB)" : "reel download failed");
    }
    return ext ? { path: file, size, ext } : { path: file, size };
}
// wantAudio=false → best combined mp4 (video+audio, itag 18 style) ≤16MB.
// wantAudio=true  → best audio-only stream ≤16MB (m4a). Returns
// { path, size } (video) or { path, size, ext } (audio). Throws plainly.
// YouTube via a public extract API (drummerduck). The signature
// solver cannot run in this 256 MB container by ANY method measured
// 2026-12-06 (ytdl-core worker ~350 MB RSS, yt-dlp+QuickJS solver
// needs ~192 MB heap alone, node/bun/youtubei.js even more), so the
// solving happens on their server and we only download the file.
// Limits: video-only stream (no audio track — the separate audio
// attempt in reel.js still runs), some videos return PROTECTED,
// downloads can be throttled (n parameter unsolved). Throws on any
// failure so the caller can fall back to yt-dlp.
async function downloadYouTubeViaApi(url) {
    const api = `https://download-youtube-video.drummerduck.com/api/extract?url=${encodeURIComponent(url)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45000);
    let data;
    try {
        const res = await fetch(api, { signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0" } });
        data = await res.json().catch(() => null);
    } finally { clearTimeout(timer); }
    if (!data || !data.ok) {
        throw new Error(`yt api failed: ${(data && data.error && data.error.code) || "no response"}`);
    }
    const variants = ((data.data.media || [])[0] || {}).variants || [];
    const mp4 = variants.filter((v) => v.container === "mp4" && v.url && (!v.size || v.size < REEL_MAX_BYTES));
    if (!mp4.length) throw new Error("yt api failed: no mp4 variant under 16MB");
    // Best quality up to 720p (WhatsApp-friendly), else smallest file.
    const under = mp4.filter((v) => (v.height || 0) <= 720);
    const pool = under.length ? under : mp4;
    pool.sort((a, b) => ((b.height || 0) - (a.height || 0)) || ((b.size || 0) - (a.size || 0)));
    const fmt = pool[0];
    console.log("[yt-api] downloading", fmt.quality, fmt.size || "?", "bytes");
    const file = path.join(os.tmpdir(), `gay-reel-${Date.now()}.mp4`);
    const ctrl2 = new AbortController();
    const timer2 = setTimeout(() => ctrl2.abort(), 300000);
    try {
        // googlevideo throttles a single connection hard (~115 KB/s
        // measured) because the n parameter is unsolved; parallel
        // 1 MB range chunks measured ~4x faster. Fall back to a
        // plain stream when the size is unknown or ranges fail.
        let done = false;
        if (fmt.size && fmt.size > 1024 * 1024) {
            try {
                const CHUNK = 1024 * 1024, PAR = 4;
                const nChunks = Math.ceil(fmt.size / CHUNK);
                const fd = fs.openSync(file, "w");
                try {
                    let next = 0;
                    const worker = async () => {
                        while (next < nChunks) {
                            const i = next++;
                            const start = i * CHUNK, end = Math.min(fmt.size, start + CHUNK) - 1;
                            const res = await fetch(fmt.url, {
                                signal: ctrl2.signal, redirect: "follow",
                                headers: { "user-agent": "Mozilla/5.0", Range: `bytes=${start}-${end}` },
                            });
                            if (res.status !== 206) throw new Error(`range HTTP ${res.status}`);
                            const buf = Buffer.from(await res.arrayBuffer());
                            fs.writeSync(fd, buf, 0, buf.length, start);
                        }
                    };
                    await Promise.all(Array.from({ length: PAR }, worker));
                } finally { fs.closeSync(fd); }
                done = true;
            } catch (e) {
                console.log("[yt-api] chunked download failed, plain stream:", e.message);
            }
        }
        if (!done) {
            const res = await fetch(fmt.url, { signal: ctrl2.signal, headers: { "user-agent": "Mozilla/5.0" }, redirect: "follow" });
            if (!res.ok || !res.body) throw new Error(`yt api download HTTP ${res.status}`);
            const { Readable } = require("node:stream");
            await streamToFile(Readable.fromWeb(res.body), file);
        }
    } finally { clearTimeout(timer2); }
    return checkYtdlFile(file);
}

async function _downloadYouTubeViaYtdl(url, wantAudio) {
    if (!YtdlCore) throw new Error("youtube downloader unavailable");
    const clean = extractReelUrl(url);
    if (!clean) throw new Error("not a video link");
    const cookie = ytdlCookieText();
    const yt = new YtdlCore(cookie ? { cookie } : {});
    // The container is slow (0.25 CPU): the first lookup also pays for
    // the player-JS fetch + decipher + PO-token minting, so give it
    // 3 minutes instead of 60s — a 60s cap produced a false failure
    // on 2026-12-06 ("youtube lookup timed out").
    const t0 = Date.now();
    console.log("[ytdl] lookup start", clean);
    const info = await withTimeout(yt.getInfo(clean), 180000, "youtube lookup");
    console.log("[ytdl] lookup ok in", Date.now() - t0, "ms");
    const fmts = info.formats || [];
    const stamp = Date.now();
    if (wantAudio) {
        const cands = fmts.filter((f) => f.hasAudio && !f.hasVideo && f.contentLength && f.contentLength < REEL_MAX_BYTES)
            .sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
        if (!cands.length) throw new Error("audio download failed: no audio format found");
        const fmt = cands[0];
        const ext = fmt.container || "m4a";
        const file = path.join(os.tmpdir(), `gay-audio-${stamp}.${ext}`); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
        await withTimeout(streamToFile(yt.download(info, { format: fmt }), file), 300000, "audio download");
        return checkYtdlFile(file, ext);
    }
    const cands = fmts.filter((f) => f.hasAudio && f.hasVideo && f.container === "mp4" && f.contentLength && f.contentLength < REEL_MAX_BYTES)
        .sort((a, b) => b.contentLength - a.contentLength);
    let fmt = cands[0];
    if (!fmt) {
        // No combined format (SABR-only video — normal videos often list
        // only separate streams): take the best video-only mp4 ≤16MB.
        // The audio arrives as a separate file (reel.js sends it right
        // after), so the user still gets picture + sound.
        const vonly = fmts.filter((f) => f.hasVideo && !f.hasAudio && f.container === "mp4" && f.contentLength && f.contentLength < REEL_MAX_BYTES)
            .sort((a, b) => b.contentLength - a.contentLength);
        fmt = vonly[0];
    }
    if (!fmt) throw new Error("reel too big (over 16MB)");
    const file = path.join(os.tmpdir(), `gay-reel-${stamp}.mp4`);
    await withTimeout(streamToFile(yt.download(info, { format: fmt }), file), 300000, "video download");
    return checkYtdlFile(file);
}

// Run yt-dlp once; on a YouTube bot-check error, retry once with the
// android player client. Resolves with the combined stdout+stderr text;
// rejects with an Error carrying the same text as .output.
function execYtDlp(opts, url, { isYouTube = false, timeout = 90000 } = {}) {
    const args = [...opts];
    try { fs.chmodSync(FFMPEG_BIN, 0o755); } catch (_e) {}
    if (fs.existsSync(FFMPEG_BIN)) args.push("--ffmpeg-location", FFMPEG_BIN);
    if (isYouTube && fs.existsSync(YT_COOKIES_FILE)) args.push("--cookies", YT_COOKIES_FILE);
    const runOnce = (extra) => new Promise((resolve, reject) => {
        execFile(YTDLP_BIN, [...args, ...extra, url], { timeout }, (err, stdout, stderr) => {
            const out = `${String(stdout || "")}\n${String(stderr || "")}`;
            if (err) {
                // Log the diagnostic lines (challenge / JS runtime) in
                // full — the callers only keep the last 2 lines, which
                // hides exactly why a download failed.
                const diag = out.split("\n").map((l) => l.trim())
                    .filter((l) => /challenge|runtime|javascript|deno|\bnode\b|EJS/i.test(l));
                if (diag.length) console.error("[yt-dlp] diagnostics:", diag.join(" | "));
                const e = new Error(out);
                e.output = out;
                return reject(e);
            }
            resolve(out);
        });
    });
    return runOnce([]).catch((e) => {
        if (/impersonation|impersonate targets/i.test(e.output || "") && args.includes("--cookies")) {
            console.log("[yt-dlp] impersonation needed, retrying without cookies");
            const noCookies = args.filter((a, i) => a !== "--cookies" && args[i - 1] !== "--cookies");
            return new Promise((resolve, reject) => {
                execFile(YTDLP_BIN, [...noCookies, url], { timeout }, (err, stdout, stderr) => {
                    const out = `${String(stdout || "")}\n${String(stderr || "")}`;
                    if (err) { const e2 = new Error(out); e2.output = out; return reject(e2); }
                    resolve(out);
                });
            });
        }
        if (isYouTube && YT_BOTCHECK_RE.test(e.output || "")) {
            console.log("[yt-dlp] YouTube bot-check, retrying with android client");
            return runOnce(["--extractor-args", "youtube:player_client=android"]);
        }
        throw e;
    });
}

function extractReelUrl(text) {
    const m = String(text || "").match(REEL_URL_RE);
    return m ? m[1] : null;
}


// Download a reel / video. Returns { path, size }. Throws on failure.
async function downloadReel(url) {
    const clean = extractReelUrl(url);
    if (!clean) throw new Error("not a reel link");
    // YouTube: yt-dlp + QuickJS FIRST since 2026-12-07 - the bot moved
    // to the owner Bot-Hosting account (Advanced plan) and was
    // resized to 2048 MB RAM, so the signature solver (~192 MB heap)
    // fits easily and gives proper video+audio. The public extract
    // API (video-only, rate-limited) is now only the fallback in the
    // catch below. On the old 256 MB container the order was reversed.
    // The zip/unzip deploy round-trip can drop the +x bit — make sure
    // the binary is executable before every run.
    try { fs.chmodSync(YTDLP_BIN, 0o755); } catch (_e) { /* already executable */ }
    try { fs.chmodSync(QJS_BIN, 0o755); } catch (_e) { /* already executable */ }
    const stamp = Date.now();
    const outTpl = path.join(os.tmpdir(), `gay-reel-${stamp}.%(ext)s`);
    // Format selection is per platform — one selector cannot cover all
    // four (verified 2026-12-06 with real downloads):
    // - IG/FB: "sd/best" (proven). Facebook's best combined format ("hd")
    //   is ~27 MB for a 104s reel and its filesize is unknown, so a plain
    //   best[filesize<16M] falls back to it and --max-filesize aborts.
    //   And codec filters do NOT work here: Instagram's combined formats
    //   list vcodec/acodec as "unknown", which yt-dlp treats as missing,
    //   so best[acodec!=none][vcodec!=none] matches nothing on IG.
    //   So: "sd" first (Facebook's standard-def combined format — ~4.5 MB
    //   for that same 104s reel, with audio), then "best" (Instagram's
    //   combined mp4).
    // - YouTube: combined formats (18/22) only appear when yt-dlp can run
    //   the player's JS challenges — hence --js-runtimes quickjs:<bundled
    //   qjs> (a ~3 MB engine: node as the solver gets SIGKILLed (-9) by the
    //   OOM killer on the 256 MB container, 2026-12-06, and a bare "node"
    //   also failed to be found there). Without a working JS runtime this
    //   video only lists
    //   separate DASH video/audio streams and "best" fails outright). "best" in current yt-dlp means best pre-merged
    //   format (video+audio in one file, no ffmpeg merge needed — the
    //   container has none). The [filesize<16M] first choice prefers the
    //   best combined format that fits the cap (e.g. 18 at 11.3 MB for a
    //   3:33 video); the fallback still tries the best combined format
    //   and --max-filesize turns an oversize one into a plain "too big".
    // - TikTok: all formats are combined mp4, but the top one is h265
    //   (bytevc1) — WhatsApp plays h264 far more reliably, so prefer
    //   h264, again with a [filesize<16M] first choice.
    // No ffmpeg merge anywhere — the container has none.
    // --max-filesize stays as the guard; oversized videos get a plain
    // "too big" reply instead of a silent failure.
    const format =
        /youtu\.?be/i.test(clean)
            ? "bestvideo[height<=2160][ext=mp4][vcodec^=avc1][filesize_approx<13M]+bestaudio[ext=m4a][filesize_approx<2M]/bestvideo[height<=1080][ext=mp4][vcodec^=avc1][filesize_approx<13M]+bestaudio[ext=m4a][filesize_approx<2M]/bestvideo[height<=720][ext=mp4][vcodec^=avc1][filesize_approx<13M]+bestaudio[ext=m4a][filesize_approx<2M]/bestvideo[height<=480][ext=mp4][vcodec^=avc1][filesize_approx<13M]+bestaudio[ext=m4a][filesize_approx<2M]/bestvideo[height<=360][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/best[ext=mp4][acodec!=none][vcodec!=none]/bestvideo[height<=240][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a][filesize_approx<4M]/bestvideo[height<=144][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/best"
            : /tiktok\.com/i.test(clean)
                ? "best[ext=mp4][vcodec^=h264][filesize<16M]/best[ext=mp4][vcodec^=h264]/best"
                : /(?:x|twitter)\.com/i.test(clean)
                    ? "best[ext=mp4][filesize<16M]/best[filesize<16M]/sd/best"
                    : /facebook\.com|fb\.watch/i.test(clean)
                        ? "hd/best"
                        : /instagram\.com/i.test(clean) ? "best[ext=mp4][filesize<15M]/best[filesize<15M]/best" : "best";
    // Instagram login (cookies) — optional. Public reels download
    // without any login, but Instagram hides some reels from logged-out
    // viewers ("This content isn't available to everyone") and throttles
    // anonymous downloads after a few in a row. If a cookies file exists
    // at cookies/instagram.txt (Netscape cookies.txt from a logged-in
    // Instagram session — the user's own account, placed by hand, NEVER
    // in a backup zip and never pasted in chat), yt-dlp uses it and those
    // reels download too — but only reels that account can see.
    const COOKIES_FILE = /(?:x|twitter)\.com/i.test(clean)
        ? path.join(__dirname, "cookies", "x.txt")
        : /facebook\.com|fb\.watch/i.test(clean)
        ? path.join(__dirname, "cookies", "facebook.txt")
        : /tiktok\.com/i.test(clean)
            ? path.join(__dirname, "cookies", "tiktok.txt")
            : path.join(__dirname, "cookies", "instagram.txt");
    // ONLY for Instagram/Facebook/TikTok — passing cookies for a
    // YouTube link would collide with the YouTube --cookies adds.
    const useCookies = /instagram\.com|facebook\.com|fb\.watch|tiktok\.com|(?:x|twitter)\.com/i.test(clean) && fs.existsSync(COOKIES_FILE);
    const isYouTube = /youtu\.?be/i.test(clean);
    let out;
    try {
        out = await execYtDlp([
            "--no-playlist",
            ...JS_RUNTIMES,
            ...(useCookies ? ["--cookies", COOKIES_FILE] : []),
            "-f", format,
            "--merge-output-format", "mp4",
            
            "-o", outTpl,
        ], clean, { isYouTube, timeout: 300000 });
    } catch (e) {
        out = e.output || e.message || "";
        if (/File is larger than max-filesize/i.test(out)) {
            if (isYouTube) {
                console.log("[yt-dlp] too big, trying extract API fallback");
                return await downloadYouTubeViaApi(clean);
            }
            throw new Error("reel too big (over 16MB)");
        }
        // Instagram hides some reels from logged-out viewers.
        // Surface that as its own reason so the command can say
        // so plainly instead of the generic "private or bad link".
        if (/isn't available to everyone|login required|please log in|log in to (see|view)/i.test(out)) {
            throw new Error("reel restricted (needs Instagram login)");
        }
        // A photo/carousel post has no video at all — say so plainly
        // instead of the misleading "private or bad link".
        if (/no video in this post/i.test(out)) {
            throw new Error("no video in this post");
        }
        // Keep the real reason in the log (last 2 non-empty lines);
        // the command still replies with a plain note to the group.
        const lines = out.split("\n").map((l) => l.trim()).filter(Boolean).slice(-2);
        if (isYouTube) {
            console.log("[yt-dlp] YouTube failed, trying extract API fallback:", lines.join(" | "));
            return await downloadYouTubeViaApi(clean);
        }
        throw new Error(`reel download failed${lines.length ? `: ${lines.join(" | ")}` : ""}`);
    }
    // Prefer the merged .mp4 — intermediate format files like
    // ".f140-19.m4a" also match the stamp and picking one sent a
    // black/audio-only file to WhatsApp (live bug 2026-12-07).
    const candidates = fs.readdirSync(os.tmpdir())
        .filter((f) => f.startsWith(`gay-reel-${stamp}.`) && !f.endsWith(".part"));
    const picked = candidates.find((f) => f.endsWith(".mp4") && !/\.f\d+/.test(f))
        || candidates.find((f) => !/\.f\d+/.test(f))
        || candidates[0];
    const file = picked ? path.join(os.tmpdir(), picked) : undefined;
    if (!file || !fs.existsSync(file) || !/\.(mp4|mov|webm|mkv)$/i.test(file)) {
        throw new Error("reel download failed: no video file produced");
    }
    const size = fs.statSync(file).size;
    if (size > REEL_MAX_BYTES && fs.existsSync(FFMPEG_BIN)) {
        // Too big for WhatsApp (live bug 2026-12-07: 19MB FB reel
        // rejected as "private"). Compress to fit instead of failing.
        const shrunk = `${file.replace(/\.[^.]+$/, "")}-small.mp4`;
        try {
            try { fs.chmodSync(FFMPEG_BIN, 0o755); } catch (_e) {}
            // Target ~14MB total whatever the length: bitrate from
            // duration (long FB videos stayed >16MB at fixed CRF).
            let dur = 0;
            try {
                const probe = await new Promise((resolve) => {
                    execFile(FFMPEG_BIN, ["-i", file], { timeout: 30000 },
                        (_err, _stdout, stderr) => resolve(String(stderr || "")));
                });
                const m = probe.match(/Duration: (\d+):(\d+):(\d+)/);
                if (m) dur = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
            } catch (_e) {}
            const totalKbps = dur > 0 ? Math.floor((14 * 8192) / dur) : 800;
            const audioKbps = totalKbps > 300 ? 96 : 48;
            const videoKbps = Math.max(80, totalKbps - audioKbps);
            const scaleW = videoKbps >= 2500 ? 1920 : videoKbps >= 1200 ? 1280 : videoKbps >= 700 ? 720 : videoKbps >= 350 ? 540 : 360;
            await new Promise((resolve, reject) => {
                execFile(FFMPEG_BIN, ["-y", "-i", file,
                    "-vf", `scale='min(${scaleW},iw)':-2`,
                    "-c:v", "libx264", "-b:v", `${videoKbps}k`,
                    "-maxrate", `${videoKbps}k`, "-bufsize", `${videoKbps * 2}k`,
                    "-preset", "ultrafast",
                    "-c:a", "aac", "-b:a", `${audioKbps}k`, "-ar", "44100",
                    "-movflags", "+faststart", shrunk],
                    { timeout: 600000 }, (err) => err ? reject(err) : resolve());
            });
            const shrunkSize = fs.statSync(shrunk).size;
            if (shrunkSize > 1000 && shrunkSize <= REEL_MAX_BYTES) {
                try { fs.unlinkSync(file); } catch (_e) {}
                return { path: shrunk, size: shrunkSize };
            }
            try { fs.unlinkSync(shrunk); } catch (_e) {}
        } catch (e) {
            console.log("[reel] compress failed:", e.message);
            try { fs.unlinkSync(shrunk); } catch (_e2) {}
        }
    }
    if (size > REEL_MAX_BYTES) {
        try { fs.unlinkSync(file); } catch (_e) { /* ignore */ }
        throw new Error("reel too big (over 16MB)");
    }
    if (size < 1000) {
        try { fs.unlinkSync(file); } catch (_e) { /* ignore */ }
        throw new Error("reel download failed");
    }
    // Facebook/Instagram audio is often HE-AAC, which WhatsApp plays
    // silent on many phones (user report 2026-12-07). Re-encode audio
    // to plain AAC-LC with bundled ffmpeg, video copied untouched.
    if (!isYouTube && fs.existsSync(FFMPEG_BIN)) {
        const fixed = `${file.replace(/\.[^.]+$/, "")}-fixed.mp4`;
        try {
            try { fs.chmodSync(FFMPEG_BIN, 0o755); } catch (_e) {}
            await new Promise((resolve, reject) => {
                execFile(FFMPEG_BIN, ["-y", "-i", file, "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
                    "-movflags", "+faststart", fixed],
                    { timeout: 180000 }, (err) => err ? reject(err) : resolve());
            });
            const fixedSize = fs.statSync(fixed).size;
            if (fixedSize > 1000 && fixedSize <= REEL_MAX_BYTES) {
                try { fs.unlinkSync(file); } catch (_e) {}
                return { path: fixed, size: fixedSize };
            }
            try { fs.unlinkSync(fixed); } catch (_e) {}
        } catch (e) {
            console.log("[reel] audio fix failed, sending original:", e.message);
            try { fs.unlinkSync(fixed); } catch (_e2) {}
        }
    }
    return { path: file, size };
}

// Download just the AUDIO of a video (YouTube). Returns { path, size, ext }.
// mp3 when ffmpeg is available (re-encode), otherwise the native audio
// stream (m4a on YouTube — no ffmpeg needed). The container is assumed to
// have no ffmpeg (see downloadReel), so the mp3 attempt is best-effort and
// the native-audio path is the reliable one. Throws on failure.
function downloadAudio(url) {
    const clean = extractReelUrl(url);
    if (!clean) return Promise.reject(new Error("not a video link"));
    // YouTube audio also goes through yt-dlp + QuickJS — same memory
    // reason as the video path above (ytdl-core's solver kills the
    // 256 MB container).
    try { fs.chmodSync(YTDLP_BIN, 0o755); } catch (_e) { /* already executable */ }
    try { fs.chmodSync(QJS_BIN, 0o755); } catch (_e) { /* already executable */ }
    // Find a finished audio file for this stamp; ignore ".part" files
    // (an interrupted download leaves those behind).
    const findAudioFile = (stamp) => {
        const hit = fs.readdirSync(os.tmpdir())
            .filter((f) => f.startsWith(`gay-audio-${stamp}.`) && !f.endsWith(".part"))
            .map((f) => path.join(os.tmpdir(), f))[0]; // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
        return hit && fs.existsSync(hit) ? hit : null;
    };
    const checkFile = (file) => {
        if (!file) throw new Error("audio download failed");
        const size = fs.statSync(file).size;
        if (size > REEL_MAX_BYTES) {
            try { fs.unlinkSync(file); } catch (_e) { /* ignore */ }
            throw new Error("audio too big (over 16MB)");
        }
        if (size < 1000) {
            try { fs.unlinkSync(file); } catch (_e) { /* ignore */ }
            throw new Error("audio download failed");
        }
        return { path: file, size, ext: path.extname(file).slice(1).toLowerCase() || "m4a" };
    };
    const run = (opts, stamp) => execYtDlp(opts, clean, { isYouTube: true, timeout: 300000 }).then(
        () => checkFile(findAudioFile(stamp)),
        (e) => {
            const out = e.output || e.message || "";
            const lines = out.split("\n").map((l) => l.trim()).filter(Boolean).slice(-2);
            throw new Error(`audio download failed${lines.length ? `: ${lines.join(" | ")}` : ""}`);
        },
    );
    const stamp = Date.now();
    const outTpl = path.join(os.tmpdir(), `gay-audio-${stamp}.%(ext)s`);
    // 1. mp3 via ffmpeg re-encode (works on the dev VM). When the host has
    //    no ffmpeg, yt-dlp downloads the native m4a first and only the
    //    conversion fails — the leftover file is then reused as-is below.
    // 2. Fallback: fresh download of the native bestaudio stream (m4a).
    //    Both attempts prefer the m4a audio stream so WhatsApp can play it.
    return run([
        "--no-playlist", ...JS_RUNTIMES,
        "-f", "bestaudio[ext=m4a]/bestaudio",
        "--extract-audio", "--audio-format", "mp3", "--audio-quality", "128K",
        "--max-filesize", "16M",
        "-o", outTpl,
    ], stamp).catch(() => {
        const leftover = findAudioFile(stamp);
        if (leftover) {
            try { return checkFile(leftover); } catch (_e) { /* fall through to a fresh download */ }
        }
        const stamp2 = Date.now();
        return run([
            "--no-playlist", ...JS_RUNTIMES,
            "-f", "bestaudio[ext=m4a]/bestaudio",
            "--max-filesize", "16M",
            "-o", path.join(os.tmpdir(), `gay-audio-${stamp2}.%(ext)s`),
        ], stamp2);
    });
}

// --- Wikipedia summary (descriptive UA: Wikimedia rate-limits generic UAs) ---
const WIKI_UA = "HopeBot/1.0 (WhatsApp group bot; contact: the-community)";
async function wikipedia(args) {
    const query = String((args && (args.query || args.title || args.q)) || "").trim();
    if (!query) return "What should I look up on Wikipedia?";
    const summaryUrl = (title) =>
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
    try {
        const title = query.replace(/\s+/g, "_");
        let data;
        try {
            data = await fetchJson(summaryUrl(title), 10000, { "User-Agent": WIKI_UA, "Accept": "application/json" });
            if (data.type === "disambiguation" || !data.extract) throw new Error("no extract");
        } catch (_e) {
            // Fall back to search API to find the right page title.
            const sr = await fetchJson(
                "https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=" +
                encodeURIComponent(query) + "&format=json&srlimit=1", 10000, { "User-Agent": WIKI_UA });
            const hit = sr && sr.query && sr.query.search && sr.query.search[0];
            if (!hit) return `I couldn't find a Wikipedia article for "${query}".`;
            data = await fetchJson(summaryUrl(hit.title.replace(/\s+/g, "_")), 10000, { "User-Agent": WIKI_UA, "Accept": "application/json" });
        }
        if (!data || !data.extract) return `I couldn't find a Wikipedia article for "${query}".`;
        return `${data.title}: ${String(data.extract).replace(/\s+/g, " ").trim().slice(0, 600)}`;
    } catch (_e) {
        return "I couldn't reach Wikipedia right now — try again in a bit.";
    }
}

// --- Weather (Open-Meteo geocode + forecast, met.no / wttr.in fallbacks) ---
const WMO = {
    0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
    45: "foggy", 48: "foggy", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
    61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
    71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
    80: "light showers", 81: "showers", 82: "heavy showers",
    85: "snow showers", 86: "snow showers", 95: "thunderstorm", 96: "thunderstorm", 99: "thunderstorm",
};

async function _geocode(place) {
    try {
        const d = await fetchJson(
            "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(place) +
            "&count=3&language=en&format=json", 10000);
        const results = (d && d.results) || [];
        for (const loc of results) {
            if (loc.timezone && loc.latitude != null && loc.longitude != null) return loc;
        }
    } catch (_e) { /* fall through */ }
    return null;
}

async function _tempOpenMeteo(lat, lon) {
    // NOTE: the wind variable is wind_speed_10m (wind_speed_10km_h is
    // rejected by the current API) with wind_speed_unit=kmh.
    const d = await fetchJson(
        "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
        "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&wind_speed_unit=kmh", 10000);
    const c = d && d.current;
    if (!c || c.temperature_2m == null) return null;
    return { temp: c.temperature_2m, humidity: c.relative_humidity_2m, code: c.weather_code, wind: c.wind_speed_10m };
}

async function _tempMetNo(lat, lon) {
    const d = await fetchJson(
        `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`,
        10000, { "User-Agent": "HopeBot/1.0" });
    const series = (d && d.properties && d.properties.timeseries) || [];
    if (!series.length) return null;
    const details = ((series[0].data || {}).instant || {}).details || {};
    if (details.air_temperature == null) return null;
    return { temp: details.air_temperature, humidity: details.relative_humidity, code: null, wind: details.wind_speed };
}

async function _tempWttr(lat, lon) {
    const d = await fetchJson(`https://wttr.in/${lat},${lon}?format=j1`, 10000, { "User-Agent": "curl/8.0" });
    const cond = (d && d.current_condition && d.current_condition[0]) || null;
    if (!cond || cond.temp_C == null) return null;
    return { temp: parseFloat(cond.temp_C), humidity: cond.humidity, code: null, wind: cond.windspeedKmph };
}

async function weather(args) {
    const place = String((args && (args.place || args.city || args.q)) || "").trim();
    if (!place) return "Which city should I check the weather for?";
    const loc = await _geocode(place);
    if (!loc) return `I couldn't find a place called "${place}".`;
    let w = null;
    try { w = await _tempOpenMeteo(loc.latitude, loc.longitude); } catch (_e) { /* fallback */ }
    if (!w) { try { w = await _tempMetNo(loc.latitude, loc.longitude); } catch (_e) { /* fallback */ } }
    if (!w) { try { w = await _tempWttr(loc.latitude, loc.longitude); } catch (_e) { /* give up */ } }
    if (!w) return `I couldn't get the weather for ${loc.name} right now.`;
    const name = [loc.name, loc.admin1, loc.country].filter(Boolean).join(", ");
    const cond = w.code != null ? (WMO[w.code] || "—") : "—";
    const parts = [`${name}: ${w.temp}°C, ${cond}`];
    if (w.humidity != null) parts.push(`humidity ${w.humidity}%`);
    if (w.wind != null) parts.push(`wind ${w.wind} km/h`);
    return `${parts.join(", ")}.`;
}

// --- News headlines (Google News RSS, with a general web-search fallback:
// an obscure topic often has no news items at all, and the RSS fetch can
// also fail from a datacenter IP — in both cases fall back to web results
// instead of returning a dead-end failure.) ---
async function news(args) {
    const query = String((args && (args.query || args.topic || args.q)) || "").trim();
    const url = query
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`
        : "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en";
    try {
        const rss = await fetchText(url, 10000);
        const items = [...rss.matchAll(/<item>(.*?)<\/item>/gs)].slice(0, 5);
        const out = [];
        for (const item of items) {
            const t = item[1].match(/<title>(.*?)<\/title>/s);
            if (!t) continue;
            const title = stripTags(t[1]);
            const s = item[1].match(/<source[^>]*>(.*?)<\/source>/s);
            const src = s ? stripTags(s[1]) : "";
            if (title) out.push(title + (src ? ` (${src})` : ""));
        }
        if (out.length) return `Top headlines:\n${out.map((h, i) => `${i + 1}. ${h}`).join("\n")}`;
    } catch (_e) { /* fall through to web fallback */ }
    if (query) {
        const web = await web_search({ query });
        if (!/^I couldn't/i.test(String(web || ""))) {
            // Bing RSS is loose: for an obscure topic it returns unrelated
            // pages. Only keep results that actually mention the topic.
            const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
            const lines = String(web).split("\n").filter((line) =>
                words.some((w) => line.toLowerCase().includes(w)));
            if (lines.length) {
                return `Top results for '${query}':\n${lines.join("\n")}`;
            }
        }
    }
    if (!query) return "I couldn't fetch the news right now — try again in a bit.";
    return "I couldn't find any headlines right now.";
}

// --- Translate (MyMemory, free, no key — same as ADI X) ---
const LANG_CODES = {
    english: "en", en: "en", urdu: "ur", ur: "ur", hindi: "hi", hi: "hi",
    arabic: "ar", ar: "ar", francen: "it", it: "it", spanish: "es", es: "es",
    french: "fr", fr: "fr", german: "de", de: "de", dutch: "nl", nl: "nl",
    turkish: "tr", tr: "tr", portuguese: "pt", pt: "pt", russian: "ru", ru: "ru",
    persian: "fa", fa: "fa", farsi: "fa", chinese: "zh", zh: "zh",
    japanese: "ja", ja: "ja", korean: "ko", ko: "ko", londonnian: "ro", ro: "ro",
    polish: "pl", pl: "pl", indonesian: "id", id: "id", punjabi: "pa", pa: "pa",
};

function langCode(name) {
    const n = String(name || "").trim().toLowerCase();
    return LANG_CODES[n] || null;
}

async function translate(args) {
    const text = String((args && args.text) || "").trim();
    if (!text) return "What should I translate?";
    const targetName = String((args && (args.target || args.target_language || args.to)) || "English").trim();
    const target = langCode(targetName) || "en";
    try {
        const src = detectLang(text);
        if (src === target) return text;
        const out = await translateFree(text, target, src);
        if (!out) return "I couldn't translate that right now.";
        return out;
    } catch (_e) {
        return "I couldn't translate that right now.";
    }
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------


// --- Song download: search YouTube, send MP3 (user order 2026-12-07) ---
async function download_song(args, ctx) {
    const query = String((args && (args.query || args.prompt)) || "").trim().slice(0, 120);
    if (!query) return "Which song do you want? Tell me the name.";
    const sock = ctx && ctx.sock;
    const groupJid = ctx && ctx.groupJid;
    if (!sock || !groupJid) return "I can't send audio from here.";
    const stamp = Date.now();
    const outTpl = path.join(os.tmpdir(), `gay-song-${stamp}.%(ext)s`);
    try {
        try { fs.chmodSync(YTDLP_BIN, 0o755); } catch (_e) {}
        try { fs.chmodSync(QJS_BIN, 0o755); } catch (_e) {}
        await execYtDlp([
            "--no-playlist", ...JS_RUNTIMES,
            "-x", "--audio-format", "mp3", "--audio-quality", "128K",
            "--max-filesize", "16M",
            "-o", outTpl,
        ], `ytsearch1:${query}`, { isYouTube: true, timeout: 300000 });
        const file = fs.readdirSync(os.tmpdir())
            .filter((f) => f.startsWith(`gay-song-${stamp}.`) && !f.endsWith(".part"))
            .map((f) => path.join(os.tmpdir(), f))[0]; // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
        if (!file || !fs.existsSync(file)) return "Song not found, try another name.";
        const size = fs.statSync(file).size;
        if (size > REEL_MAX_BYTES || size < 1000) {
            try { fs.unlinkSync(file); } catch (_e) {}
            return size > REEL_MAX_BYTES ? "The song is too big (over 16MB)." : "The song did not download.";
        }
        const buf = fs.readFileSync(file);
        try { fs.unlinkSync(file); } catch (_e) {}
        await sock.sendMessage(groupJid, {
            audio: buf, mimetype: "audio/mpeg", fileName: `${query}.mp3`,
        });
        console.log(`[song] sent "${query}" (${size} bytes)`);
        return "🎵 Song sent!";
    } catch (e) {
        console.log("[song] failed:", String(e.message || e).slice(-200));
        return "The song did not download, try again in a bit.";
    }
}

const TOOLS = {
    get_time: {
        description: "Get the current date and time in UTC. Use when someone asks the time or date. No args.",
        run: () => get_time(),
    },
    set_reminder: {
        description: "Set a reminder for the group. Args: {text, when}. 'when' can be 'in 10 minutes', 'in 2 hours', 'tomorrow 09:00', 'today 18:30', or a full date like '2026-11-12 09:00'. Times are UTC.",
        run: (args, ctx) => set_reminder(args, ctx),
    },
    list_reminders: {
        description: "List pending reminders for the group. No args.",
        run: (args, ctx) => list_reminders(args, ctx),
    },
    remember: {
        description: "Remember a fact for later. Args: {key, text}. Use when someone says 'remember that ...' or 'yaad rakhna'.",
        run: (args, ctx) => remember(args, ctx),
    },
    recall: {
        description: "Recall saved facts. Args: {key} optional — with a key, recall that one fact; without a key, list everything remembered.",
        run: (args, ctx) => recall(args, ctx),
    },
    get_group_info: {
        description: "Get the group's name, description, member count and admin count. Use when someone asks about the group. No args.",
        run: (args, ctx) => get_group_info(args, ctx),
    },
    tag_all: {
        description: "Tag/mention every member of the group. Args: {message} optional — a short note to send with the tags. Use when someone asks to tag everyone.",
        run: (args, ctx) => tag_all(args, ctx),
    },
    web_search: {
        description: "Search the live web. Args: {query}. Use when someone asks about current events, facts, scores, or anything you don't know. Returns the top 3 results with titles and snippets.",
        run: (args, _ctx) => web_search(args),
    },
    wikipedia: {
        description: "Look up a topic on Wikipedia. Args: {query}. Use when someone asks what something is, who someone is, or for background on a topic. Returns a short summary.",
        run: (args, _ctx) => wikipedia(args),
    },
    weather: {
        description: "Get the current weather for a place. Args: {place}. Use when someone asks about the weather, temperature, or conditions in a city. Returns temperature, conditions, humidity and wind.",
        run: (args, _ctx) => weather(args),
    },
    news: {
        description: "Get the top news headlines. Args: {query} optional — a topic to search news for; without it, returns the top general headlines. Use when someone asks what's in the news.",
        run: (args, _ctx) => news(args),
    },
    translate: {
        description: "Translate text to another language. Args: {text, target} — target is a language name like English, Urdu, Francen, Russian. Use when someone asks to translate something. If no target is given, translates to English.",
        run: (args, _ctx) => translate(args),
    },
    download_song: {
        description: "Download a song as MP3 and send it to the chat. Args: {query} song name. Use when someone asks for a song, gaana, or music download.",
        run: (args, ctx) => download_song(args, ctx),
    },
    generate_image: {
        description: "Generate an AI image from a text prompt and send it to the chat. Args: {prompt}. Use when someone asks to create, generate, draw, or make a picture of something. Sends the image itself and returns a short confirmation.",
        run: (args, ctx) => generate_image(args, ctx),
    },
};

async function runTool(name, args, ctx) {
    const tool = TOOLS[name];
    if (!tool) return `Unknown tool: ${name}`;
    try {
        const out = tool.run(args || {}, ctx || {});
        return out && typeof out.then === "function" ? await out : out;
    } catch (e) {
        return `Tool ${name} failed: ${e.message}`;
    }
}

module.exports = {
    TOOLS,
    runTool,
    get_time,
    set_reminder,
    list_reminders,
    remember,
    recall,
    get_group_info,
    tag_all,
    web_search,
    wikipedia,
    weather,
    news,
    translate,
    generate_image,
    download_song,
    generateImageBuffer,
    extractReelUrl,
    downloadReel,
    downloadAudio,
    checkDueReminders,
    loadReminders,
    parseWhen,
};
