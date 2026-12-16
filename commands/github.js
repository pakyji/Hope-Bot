// .github — GitHub repo (or user) info from the official GitHub API.
// Usage: .github <owner/repo>  |  .github <username>  |  .github <github-url>
const B = require("../utils/bigPack");
const GH_HEADERS = { Accept: "application/vnd.github+json" };

module.exports = B.safe("github", "GitHub repo/user info. Usage: .github <owner/repo>", async (sock, msg, sender, args) => {
    let input = (args[0] || "").trim();
    if (!input) return B.send(sock, msg, sender, "🐙 Usage: .github <owner/repo>\nExample: .github facebook/react\nOr just a username: .github torvalds");
    input = input.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    if (!/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)?$/.test(input)) {
        return B.send(sock, msg, sender, "❌ Please fix the format: .github owner/repo");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    try {
        if (input.includes("/")) {
            const r = await B.fetchJson(`https://api.github.com/repos/${input}`, { headers: GH_HEADERS });
            const lines = [
                `🐙 *${r.full_name}*${r.archived ? " (archived)" : ""}${r.fork ? " (fork)" : ""}`,
                r.description ? `\n${String(r.description).slice(0, 300)}` : "",
                `\n\n⭐ Stars: ${(r.stargazers_count || 0).toLocaleString("en-US")}   🍴 Forks: ${(r.forks_count || 0).toLocaleString("en-US")}`,
                `\n👀 Watchers: ${(r.subscribers_count || 0).toLocaleString("en-US")}   🐛 Open issues: ${(r.open_issues_count || 0).toLocaleString("en-US")}`,
                r.language ? `\n💻 Language: ${r.language}` : "",
                r.license && r.license.spdx_id ? `\n📜 License: ${r.license.spdx_id}` : "",
                `\n🌿 Default branch: ${r.default_branch || "-"}`,
                Array.isArray(r.topics) && r.topics.length ? `\n🏷️ Topics: ${r.topics.slice(0, 8).join(", ")}` : "",
                r.homepage ? `\n🌐 Homepage: ${r.homepage}` : "",
                r.pushed_at ? `\n🕐 Last push: ${String(r.pushed_at).slice(0, 10)}` : "",
                `\n\n${r.html_url}`,
            ];
            return B.send(sock, msg, sender, lines.join(""));
        }
        const u = await B.fetchJson(`https://api.github.com/users/${input}`, { headers: GH_HEADERS });
        const lines = [
            `🐙 *${u.name || u.login}* (@${u.login})`,
            u.bio ? `\n${String(u.bio).slice(0, 300)}` : "",
            `\n\n📦 Public repos: ${u.public_repos || 0}   👥 Followers: ${(u.followers || 0).toLocaleString("en-US")}   Following: ${(u.following || 0).toLocaleString("en-US")}`,
            u.location ? `\n📍 ${u.location}` : "",
            u.blog ? `\n🌐 ${u.blog}` : "",
            u.created_at ? `\n🗓️ Joined: ${String(u.created_at).slice(0, 10)}` : "",
            `\n\n${u.html_url}`,
        ];
        return B.send(sock, msg, sender, lines.join(""));
    } catch (e) {
        if (String(e.message).includes("404")) return B.send(sock, msg, sender, `❌ "${input}" was not found on GitHub.`);
        if (String(e.message).includes("403")) return B.send(sock, msg, sender, "❌ GitHub API rate limit reached. Please try again in a little while.");
        throw e;
    }
});
