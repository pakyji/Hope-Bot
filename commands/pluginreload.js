// .pluginreload — owner only. Clears the require cache for commands/*.js
// and fresh-requires each file as a load/syntax check, reporting failures.
// HONEST LIMIT: index.js built its dispatcher Map at startup and still
// holds the OLD handler references, so changed/new commands do NOT go live
// from this alone — a .restart is required. This proves the files load.
const fs = require("node:fs");
const path = require("node:path");
const B = require("../utils/bigPack");

module.exports = B.safe("pluginreload", "Clear command require-cache + load-check (owner only). Usage: .pluginreload", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;

    const dir = __dirname;
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort(); } catch (_e) {}

    let cleared = 0;
    for (const key of Object.keys(require.cache)) {
        if (key.startsWith(dir + path.sep)) { delete require.cache[key]; cleared++; }
    }

    const ok = [];
    const failed = [];
    for (const file of files) {
        try {
            const mod = require(path.join(dir, file));
            if (mod && mod.name && typeof mod.execute === "function") ok.push(mod.name);
            else failed.push(`${file} (name/execute missing)`);
        } catch (e) {
            failed.push(`${file} (${String(e && e.message).slice(0, 80)})`);
        }
    }

    return B.send(sock, msg, sender,
        "♻️ *Plugin reload — load check complete*\n\n" +
        `Cache cleared: ${cleared} modules\n` +
        `Load OK: ${ok.length}/${files.length} command files\n` +
        (failed.length ? `❌ Fail:\n${failed.slice(0, 10).map((f) => `• ${f}`).join("\n")}${failed.length > 10 ? `\n…and ${failed.length - 10} more` : ""}\n` : "No file failed ✅\n") +
        "\n⚠️ The truth is, friend: the dispatcher (index.js) still holds the old handlers — " +
        "*.restart* is required to make new/changed commands live. " +
        "This command only proves the files load without errors.");
});
