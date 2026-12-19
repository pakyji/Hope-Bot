const fs = require("node:fs");
const path = require("node:path");

const settingsPath = path.join(__dirname, "../settings.json");

try {
    if (!fs.existsSync(settingsPath)) fs.writeFileSync(settingsPath, JSON.stringify({}));
} catch (_e) { /* read-only fs must not crash require() */ }
// Cache by mtime: getGroupSettings runs per group message and was
// re-reading+parsing the file every time (audit 2026-12-14).
let _cache = null, _cacheMtime = 0;
function readSettings() {
    const st = fs.statSync(settingsPath);
    if (_cache && st.mtimeMs === _cacheMtime) return _cache;
    _cache = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    _cacheMtime = st.mtimeMs;
    return _cache;
}

function getGroupSettings(groupId) {
    try {
        const data = readSettings();
        return { antiLink: false, voiceReply: true, voiceText: true, ocrText: false, antiViewOnce: true, ...(data[groupId] || {}) };
    } catch (_error) {
        return { antiLink: false, voiceReply: true, voiceText: true, ocrText: false, antiViewOnce: true };
    }
}

function setGroupSetting(groupId, key, value) {
    try {
        const data = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
        if (!data[groupId]) {
            data[groupId] = { antiLink: false };
        }
        data[groupId][key] = value;
        fs.writeFileSync(settingsPath, JSON.stringify(data, null, 2)); _cache = data; try { _cacheMtime = fs.statSync(settingsPath).mtimeMs; } catch (_e) {}
    } catch (error) {
        console.error("Error saving group setting:", error);
    }
}

module.exports = { getGroupSettings, setGroupSetting };
