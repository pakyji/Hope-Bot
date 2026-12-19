// .npm — npm package info from the official npm registry.
// Usage: .npm <package>   e.g. .npm express  |  .npm @whiskeysockets/baileys
const B = require("../utils/bigPack");

module.exports = B.safe("npm", "npm package info. Usage: .npm <package>", async (sock, msg, sender, args) => {
    const pkg = (args[0] || "").trim();
    if (!pkg) return B.send(sock, msg, sender, "📦 Usage: .npm <package>\nExample: .npm express\nExample: .npm @whiskeysockets/baileys");
    if (!/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i.test(pkg)) {
        return B.send(sock, msg, sender, "❌ That does not look like a valid npm package name, friend.");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    let data;
    try {
        data = await B.fetchJson(`https://registry.npmjs.org/${encodeURIComponent(pkg)}`);
    } catch (e) {
        if (String(e.message).includes("404")) return B.send(sock, msg, sender, `❌ No package named "${pkg}" was found on npm.`);
        throw e;
    }
    const latest = (data["dist-tags"] || {}).latest || "";
    const ver = (data.versions || {})[latest] || {};
    const deps = ver.dependencies ? Object.keys(ver.dependencies).length : 0;
    const published = data.time && latest && data.time[latest] ? String(data.time[latest]).slice(0, 10) : "";
    let downloads = "";
    try {
        const dl = await B.fetchJson(`https://api.npmjs.org/downloads/point/last-week/${encodeURIComponent(pkg)}`);
        if (dl && typeof dl.downloads === "number") downloads = `\n⬇️ Downloads (last week): ${dl.downloads.toLocaleString("en-US")}`;
    } catch (_e) { /* downloads are optional */ }
    const repo = ver.repository && (ver.repository.url || ver.repository);
    const lines = [
        `📦 *${data.name || pkg}*${latest ? ` v${latest}` : ""}`,
        data.description ? `\n${String(data.description).slice(0, 300)}` : "",
        downloads,
        ver.license || data.license ? `\n📜 License: ${ver.license || data.license}` : "",
        published ? `\n🗓️ Latest published: ${published}` : "",
        `\n🧩 Dependencies: ${deps}`,
        Array.isArray(data.keywords) && data.keywords.length ? `\n🏷️ Keywords: ${data.keywords.slice(0, 8).join(", ")}` : "",
        data.homepage ? `\n🌐 Homepage: ${data.homepage}` : "",
        repo ? `\n🔗 Repository: ${String(repo).replace(/^git\+/, "").replace(/\.git$/, "")}` : "",
        `\n\nInstall: \`npm install ${data.name || pkg}\``,
        `\nhttps://www.npmjs.com/package/${data.name || pkg}`,
    ];
    return B.send(sock, msg, sender, lines.join(""));
});
