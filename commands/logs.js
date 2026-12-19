// .logs [lines] — owner-only tail of bot.log, secret-scrubbed.
// Honest when no log file exists (e.g. hosting keeps logs in its panel).
const fs = require("node:fs");
const path = require("node:path");
const B = require("../utils/bigPack");

function scrub(line) {
    return String(line)
        .replace(/([A-Za-z0-9_-]*(api[_-]?key|access[_-]?token|auth|bearer|cookie|credential|npsso|password|passwd|secret|session|token)[A-Za-z0-9_-]*)\s*[:=]\s*\S+/gi, "$1=[redacted]")
        .replace(/\b(sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,})\b/g, "[redacted]")
        .replace(/\b[A-Za-z0-9+/=_-]{40,}\b/g, "[redacted]")
        .slice(0, 200);
}

module.exports = B.safe("logs", "Owner only: last lines of bot.log. Usage: .logs [1-50]", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return; if (String(sender).endsWith("@g.us")) return B.send(sock,msg,sender,"Use this command in private chat only.");
    let n = parseInt(args && args[0], 10);
    if (!Number.isFinite(n)) n = 30;
    n = Math.min(50, Math.max(1, n));
    const candidates = [
        path.join(__dirname, "..", "bot.log"),
        path.join(__dirname, "..", "logs", "bot.log"),
        path.join(process.cwd(), "bot.log"),
    ];
    const file = candidates.find((p) => { try { return fs.statSync(p).isFile(); } catch (_e) { return false; } });
    if (!file) {
        return B.send(sock, msg, sender,
            "📄 bot.log file not found — no log file is being saved on this hosting, " +
            "so there is nothing to show here. Check the hosting panel logs.");
    }
    // Read only the tail (last 256KB) so a huge log never blocks the bot.
    const fd = fs.openSync(file, "r");
    let raw = "";
    try {
        const size = fs.fstatSync(fd).size;
        const len = Math.min(size, 256 * 1024);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, size - len);
        raw = buf.toString("utf8");
    } finally { fs.closeSync(fd); }
    const lines = raw.split(/\r?\n/).filter((l) => l.trim()).slice(-n).map(scrub);
    if (!lines.length) return B.send(sock, msg, sender, "📄 bot.log is empty; no lines found.");
    let text = `📄 *bot.log* — last ${lines.length} lines\n\n${lines.join("\n")}`;
    if (text.length > 3500) text = `${text.slice(0, 3500)}\n…(truncated)`;
    await B.send(sock, msg, sender, text);
});
