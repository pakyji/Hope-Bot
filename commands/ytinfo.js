// .ytinfo — YouTube video info (yt-dlp JSON, web_search fallback).
// Usage: .ytinfo <youtube link>
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const B = require("../utils/bigPack");
const { web_search } = require("../tools");

const YTDLP = path.join(__dirname, "..", "yt-dlp");

function fmtDuration(sec) {
    const s = Math.round(Number(sec) || 0);
    if (!s) return "";
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
             : `${m}:${String(r).padStart(2, "0")}`;
}
function fmtNum(n) {
    return (n === undefined || n === null || Number.isNaN(Number(n))) ? "" : Number(n).toLocaleString("en-US");
}
function fmtDate(d) {
    const s = String(d || "");
    return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : "";
}

function ytDlpInfo(url) {
    return new Promise((resolve, reject) => {
        execFile(YTDLP, ["--dump-single-json", "--no-playlist", "--no-warnings", "--", url],
            { timeout: 60000, maxBuffer: 8 * 1024 * 1024 },
            (err, stdout) => {
                if (err && !stdout) return reject(err);
                try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
            });
    });
}

module.exports = B.safe("ytinfo", "YouTube video info. Usage: .ytinfo <youtube link>", async (sock, msg, sender, args) => {
    const input = args.join(" ").trim();
    const match = input.match(/https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?[^\s]*|shorts\/[^\s]+|live\/[^\s]+)|youtu\.be\/[^\s]+)/i);
    if (!match) {
        return B.send(sock, msg, sender, "▶️ Usage: .ytinfo <YouTube link>\nExample: .ytinfo https://youtu.be/xxxx");
    }
    const url = match[0];
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    if (fs.existsSync(YTDLP)) {
        try {
            const v = await ytDlpInfo(url);
            const lines = [`▶️ *${v.title || "Untitled"}*`];
            const channel = v.channel || v.uploader;
            if (channel) lines.push(`👤 Channel: ${channel}`);
            const dur = v.duration_string || fmtDuration(v.duration);
            if (dur) lines.push(`⏱️ Duration: ${dur}`);
            if (fmtNum(v.view_count)) lines.push(`👁️ Views: ${fmtNum(v.view_count)}`);
            if (fmtNum(v.like_count)) lines.push(`👍 Likes: ${fmtNum(v.like_count)}`);
            if (fmtDate(v.upload_date)) lines.push(`📅 Uploaded: ${fmtDate(v.upload_date)}`);
            const desc = String(v.description || "").trim().slice(0, 500);
            if (desc) lines.push(`\n${desc}${String(v.description).length > 500 ? "…" : ""}`);
            lines.push(`\n🔗 ${v.webpage_url || url}`);
            return B.send(sock, msg, sender, lines.join("\n"));
        } catch (e) {
            console.error("[ytinfo] yt-dlp failed, web fallback:", e && e.message);
        }
    }
    try {
        const out = await web_search({ query: url });
        return B.send(sock, msg, sender, `▶️ Video info:\n\n${out}\n\n🔗 ${url}`);
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ Video info is not available right now, try again in a little while.");
    }
});
