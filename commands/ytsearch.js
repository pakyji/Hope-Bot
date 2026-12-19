// .ytsearch — search YouTube (yt-dlp flat search, web_search fallback).
// Usage: .ytsearch <query>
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

function ytDlpSearch(query) {
    return new Promise((resolve, reject) => {
        execFile(YTDLP, ["--flat-playlist", "--dump-json", "--no-warnings", "--", `ytsearch5:${query}`],
            { timeout: 60000, maxBuffer: 4 * 1024 * 1024 },
            (err, stdout) => {
                if (err && !stdout) return reject(err);
                const items = String(stdout || "").split("\n").filter(Boolean).map((line) => {
                    try { return JSON.parse(line); } catch (_e) { return null; }
                }).filter(Boolean);
                if (!items.length) return reject(new Error("no results"));
                resolve(items);
            });
    });
}

module.exports = B.safe("ytsearch", "Search YouTube videos. Usage: .ytsearch <query>", async (sock, msg, sender, args) => {
    const query = args.join(" ").trim().slice(0, 120);
    if (!query) return B.send(sock, msg, sender, "▶️ Usage: .ytsearch <query>\nExample: .ytsearch Bohemia Gumrah");
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    if (fs.existsSync(YTDLP)) {
        try {
            const items = await ytDlpSearch(query);
            const lines = items.slice(0, 5).map((v, i) => {
                const url = v.id ? `https://www.youtube.com/watch?v=${v.id}` : (v.url || "");
                const meta = [v.channel || v.uploader, fmtDuration(v.duration)].filter(Boolean).join(" • ");
                return `${i + 1}. *${v.title || "Untitled"}*${meta ? `\n   ${meta}` : ""}\n   ${url}`;
            });
            return B.send(sock, msg, sender, `▶️ YouTube: *${query}*\n\n${lines.join("\n\n")}`);
        } catch (e) {
            console.error("[ytsearch] yt-dlp failed, web fallback:", e && e.message);
        }
    }
    try {
        const out = await web_search({ query: `${query} youtube` });
        return B.send(sock, msg, sender, `▶️ YouTube search: *${query}*\n\n${out}`);
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ YouTube search is not working right now, try again in a little while.");
    }
});
