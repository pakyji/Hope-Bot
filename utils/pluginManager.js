// pluginManager.js — owner-only Gist plugin install/list/remove (2026-12-16).
//
// SAFETY MODEL (installing code from a link is remote code execution, so
// every gate below must pass before anything is written or loaded):
//  1. Caller commands are owner-only (B.requireOwner) — strangers never
//     reach this module.
//  2. URL allowlist: https gist.github.com / gist.githubusercontent.com
//     only. The code is fetched from the official GitHub API, never from
//     an arbitrary host, and redirects to other hosts are refused.
//  3. Single .js file, max 64 KB, valid command name, no collision with
//     a built-in command (built-ins can never be overwritten/removed).
//  4. Static scan: syntax must compile (vm.Script, compile only), the
//     only allowed require() is ../../utils/bigPack, and dangerous
//     capabilities are banned (child_process, eval, Function, process,
//     fs, network modules, global, __proto__, constructor tricks, ...).
//  5. Load check: after writing, the module must export
//     { name (matching), description, execute() } or it is rolled back.
// Installed plugins live in commands/plugins/ and are hot-loaded into the
// dispatcher Map, so .install / .remove work without a restart. They are
// re-loaded on startup via loadInstalledPlugins(). Registry (source gist,
// dates) persists in utils/installedPlugins.json.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const PLUGINS_DIR = path.join(__dirname, "..", "commands", "plugins");
const REGISTRY_PATH = path.join(__dirname, "installedPlugins.json");
const MAX_BYTES = 64 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const PROTECTED = new Set(["install", "plugins", "remove", "pluginlist", "pluginreload", "uninstall", "restart", "update", "forceupdate", "help", "menu", "eval", "shutdown"]);

let commandsMap = null;
function setRegistry(map) { commandsMap = map; }

function readRegistry() {
    try { const r = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8")); return (r && typeof r === "object") ? r : {}; }
    catch (_e) { return {}; }
}
function writeRegistry(reg) {
    fs.mkdirSync(path.dirname(REGISTRY_PATH), { recursive: true });
    fs.writeFileSync(`${REGISTRY_PATH}.tmp`, JSON.stringify(reg, null, 1));
    fs.renameSync(`${REGISTRY_PATH}.tmp`, REGISTRY_PATH);
}
function listPlugins() {
    const reg = readRegistry();
    return Object.keys(reg).sort().map((name) => ({ name, ...reg[name] }));
}

// ---- URL / gist fetching -------------------------------------------------
function parseGistUrl(raw) {
    let u;
    try { u = new URL(String(raw || "").trim()); } catch (_e) { return null; }
    if (u.protocol !== "https:") return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (u.hostname === "gist.github.com") {
        // /<user>/<id> or /<id>
        const id = parts[parts.length - 1] || "";
        if (/^[a-f0-9]{8,64}$/i.test(id)) return id;
        return null;
    }
    if (u.hostname === "gist.githubusercontent.com") {
        // /<user>/<id>/raw/<rev>/<file>
        const id = parts.find((p) => /^[a-f0-9]{20,64}$/i.test(p));
        return id || null;
    }
    return null;
}

async function fetchJsonStrict(url) {
    const res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(20000),
        headers: { "User-Agent": "Hope-Bot/1.0", "Accept": "application/vnd.github+json" },
    });
    if (res.status >= 300 && res.status < 400) throw new Error("redirect refused");
    if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
    return res.json();
}
async function fetchTextStrict(url) {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "gist.githubusercontent.com") throw new Error("raw host not allowed");
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Hope-Bot/1.0" } });
    if (res.status >= 300 && res.status < 400) throw new Error("redirect refused");
    if (!res.ok) throw new Error(`raw fetch HTTP ${res.status}`);
    return res.text();
}

// Returns { code, filename, gistId } or throws with a user-safe message.
async function fetchGistPlugin(rawUrl, wantedFile) {
    const gistId = parseGistUrl(rawUrl);
    if (!gistId) throw new Error("That is not a valid Gist link. Send a https://gist.github.com/... link.");
    const gist = await fetchJsonStrict(`https://api.github.com/gists/${gistId}`);
    const files = Object.values(gist.files || {}).filter((f) => f && /\.js$/i.test(f.filename || ""));
    if (!files.length) throw new Error("That Gist has no .js file.");
    let file = null;
    if (wantedFile) file = files.find((f) => f.filename.toLowerCase() === String(wantedFile).toLowerCase());
    else if (files.length === 1) file = files[0];
    if (!file) throw new Error(`That Gist has ${files.length} .js files: ${files.map((f) => f.filename).join(", ")}. Use .install <gist link> <filename>.`);
    if (file.size > MAX_BYTES) throw new Error("Plugin is too large (max 64 KB).");
    let code = file.content;
    if (file.truncated || typeof code !== "string") code = await fetchTextStrict(file.raw_url);
    return { code, filename: file.filename, gistId };
}

// ---- Static validation ---------------------------------------------------
const BANNED = [
    [/\bchild_process\b/, "child_process"],
    [/\beval\s*\(/, "eval()"],
    [/\bFunction\s*\(/, "Function()"],
    [/\bprocess\s*\./, "process access"],
    [/\bglobal(This)?\s*\./, "global access"],
    [/\b__dirname\b|\b__filename\b/, "__dirname/__filename"],
    [/\b__proto__\b/, "__proto__"],
    [/\bconstructor\s*\.\s*constructor\b/, "constructor trick"],
    [/\bReflect\s*\./, "Reflect"],
    [/\bimport\s*\(/, "dynamic import"],
    [/^\s*import\s/m, "ES import"],
    [/\bsetInterval\s*\(/, "setInterval"],
    [/\bwhile\s*\(\s*true\s*\)/, "infinite loop"],
    [/\bfor\s*\(\s*;\s*;\s*\)/, "infinite loop"],
    [/\brequire\s*\(\s*[^"']/, "dynamic require"],
    [/\bmodule\b/, "module access"], [/\bfetch\s*\(/, "fetch"], [/\bBuffer\b/, "Buffer"], [/\bconstructor\b/, "constructor"], [/\\u[0-9a-fA-F]{4}/, "unicode escape"], [/\bglobalThis\b/, "globalThis"], [/\bwhile\s*\(\s*1\s*\)/, "infinite loop"],
];
const ALLOWED_REQUIRE = "../../utils/bigPack";

function validateCode(code, expectedName) {
    const errors = [];
    if (typeof code !== "string" || !code.trim()) errors.push("empty file");
    if (Buffer.byteLength(code || "", "utf8") > MAX_BYTES) errors.push("larger than 64 KB");
    if (errors.length) return errors;
    try { new vm.Script(code, { filename: `${expectedName}.js` }); }
    catch (e) { errors.push(`syntax error: ${String(e.message).slice(0, 120)}`); return errors; }
    for (const [re, label] of BANNED) if (re.test(code)) errors.push(`banned: ${label}`);
    const reqs = [...code.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
    for (const r of reqs) if (r !== ALLOWED_REQUIRE) errors.push(`require not allowed: ${r} (only ${ALLOWED_REQUIRE})`);
    // Declared command name must match the file/plugin name.
    const declared = (code.match(/B\.safe\(\s*["']([a-z0-9_-]+)["']/i) || code.match(/\bname\s*:\s*["']([a-z0-9_-]+)["']/i) || [])[1];
    if (!declared) errors.push('no command name found (use B.safe("name", ...) or name: "name")');
    else if (declared.toLowerCase() !== expectedName) errors.push(`command name "${declared}" does not match plugin name "${expectedName}"`);
    if (!/module\.exports\s*=/.test(code)) errors.push("missing module.exports");
    return errors;
}

function pluginNameFromFilename(filename) {
    return String(filename || "").replace(/\.js$/i, "").toLowerCase();
}

// ---- Install / remove / startup load -------------------------------------
async function installFromGist(rawUrl, wantedFile) {
    const { code, filename, gistId } = await fetchGistPlugin(rawUrl, wantedFile);
    const name = pluginNameFromFilename(filename);
    if (!NAME_RE.test(name)) throw new Error(`Plugin name "${name}" is invalid. Rename the Gist file to lowercase letters/numbers, e.g. hello.js.`);
    if (PROTECTED.has(name)) throw new Error(`.${name} is a protected built-in command and cannot be replaced.`);
    const reg = readRegistry();
    const isUpdate = !!reg[name];
    if (!isUpdate && commandsMap && commandsMap.has(name)) {
        throw new Error(`.${name} already exists as a built-in command. Built-ins cannot be overwritten.`);
    }
    const errors = validateCode(code, name);
    if (errors.length) throw new Error(`Plugin rejected by safety scan:\n• ${errors.join("\n• ")}`);

    fs.mkdirSync(PLUGINS_DIR, { recursive: true });
    const dest = path.join(PLUGINS_DIR, `${name}.js`); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    const backup = isUpdate && fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : null;
    fs.writeFileSync(`${dest}.tmp`, code);
    fs.renameSync(`${dest}.tmp`, dest);
    let mod;
    try {
        delete require.cache[require.resolve(dest)];
        mod = require(dest);
        if (!mod || String(mod.name || "").toLowerCase() !== name || typeof mod.execute !== "function") {
            throw new Error("plugin must export { name, description, execute }");
        }
    } catch (e) {
        // Roll back: restore previous version or remove the bad file.
        try { delete require.cache[require.resolve(dest)]; } catch (_e2) {}
        if (backup !== null) fs.writeFileSync(dest, backup); else { try { fs.unlinkSync(dest); } catch (_e2) {} }
        throw new Error(`Plugin failed to load and was rolled back: ${String(e.message).slice(0, 160)}`);
    }
    reg[name] = {
        description: String(mod.description || "").slice(0, 200),
        gistId,
        source: `https://gist.github.com/${gistId}`,
        file: filename,
        installedAt: (reg[name] && reg[name].installedAt) || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };
    writeRegistry(reg);
    if (commandsMap) commandsMap.set(name, mod); // hot-load, no restart needed
    return { name, description: reg[name].description, updated: isUpdate, source: reg[name].source };
}

function removePlugin(rawName) {
    const name = String(rawName || "").toLowerCase().replace(/^\./, "");
    if (!NAME_RE.test(name)) throw new Error("Give a valid plugin name, e.g. .remove hello");
    if (PROTECTED.has(name)) throw new Error(`.${name} is a protected built-in command and cannot be removed.`);
    const reg = readRegistry();
    if (!reg[name]) throw new Error(`.${name} is not an installed Gist plugin. Built-in commands cannot be removed. See .plugins.`);
    const dest = path.join(PLUGINS_DIR, `${name}.js`);
    try { delete require.cache[require.resolve(dest)]; } catch (_e) {}
    try { fs.unlinkSync(dest); } catch (e) { if (e.code !== "ENOENT") throw e; }
    delete reg[name];
    writeRegistry(reg);
    if (commandsMap) commandsMap.delete(name);
    return { name };
}

function loadInstalledPlugins(map) {
    setRegistry(map);
    const reg = readRegistry();
    let loaded = 0;
    for (const name of Object.keys(reg)) {
        const dest = path.join(PLUGINS_DIR, `${name}.js`);
        try {
            const code = fs.readFileSync(dest, "utf8");
            const errors = validateCode(code, name);
            if (errors.length) { console.error(`[plugins] skipping .${name}: ${errors.join("; ")}`); continue; }
            if (map.has(name) && !reg[name]) continue;
            const mod = require(dest);
            if (mod && String(mod.name || "").toLowerCase() === name && typeof mod.execute === "function") {
                map.set(name, mod); loaded++;
                console.log(`✅ Loaded plugin: ${name}`);
            }
        } catch (e) { console.error("[plugins] .%s failed to load:", name, e.message); }
    }
    return loaded;
}

module.exports = {
    setRegistry, listPlugins, installFromGist, removePlugin, loadInstalledPlugins,
    // exported for tests
    _parseGistUrl: parseGistUrl, _validateCode: validateCode, _pluginNameFromFilename: pluginNameFromFilename,
    _PLUGINS_DIR: PLUGINS_DIR, _REGISTRY_PATH: REGISTRY_PATH,
};
