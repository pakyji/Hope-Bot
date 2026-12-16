// .screenshot — screenshot of a public website as an image.
// Usage: .screenshot <url>   e.g. .screenshot https://example.com
// Rendered by the free thum.io service (no API key). SSRF guard: only
// http/https on standard ports, no credentials in the URL, and hosts
// resolving to private/local/link-local addresses are refused.
const dns = require("dns").promises;
const net = require("net");
const B = require("../utils/bigPack");

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 45000;

function isPrivateIp(ip) {
    const h = String(ip || "").toLowerCase().replace(/^\[|\]$/g, "");
    if (net.isIPv4(h)) {
        const [a, b] = h.split(".").map(Number);
        return a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224 ||
            (a === 100 && b >= 64 && b <= 127);
    }
    if (net.isIPv6(h)) {
        if (h === "::1" || h === "::") return true;
        if (h.startsWith("::ffff:")) return isPrivateIp(h.slice(7));
        const first = parseInt(h.split(":")[0] || "0", 16);
        return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
    }
    return true; // unparseable = refuse
}

function isPrivateHostName(host) {
    const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    return h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".home");
}

// Returns {url} or {error} — exported for tests.
async function validateTarget(raw) {
    let u;
    try { u = new URL(raw); } catch (e) { return { error: "bad url" }; }
    if (!/^https?:$/.test(u.protocol)) return { error: "protocol" };
    if (u.username || u.password) return { error: "credentials" };
    if (u.port && u.port !== "80" && u.port !== "443") return { error: "port" };
    const host = u.hostname.toLowerCase();
    if (!host || isPrivateHostName(host)) return { error: "private host" };
    if (net.isIP(host.replace(/^\[|\]$/g, ""))) {
        if (isPrivateIp(host)) return { error: "private ip" };
    } else {
        let addrs;
        try { addrs = await dns.lookup(host, { all: true }); }
        catch (e) { return { error: "dns" }; }
        if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return { error: "private ip" };
    }
    return { url: u.toString(), host };
}

async function fetchScreenshot(targetUrl) {
    const shotUrl = "https://image.thum.io/get/width/1024/crop/768/noanimate/" + targetUrl;
    const res = await fetch(shotUrl, {
        redirect: "follow",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; HopeBot/1.0)" },
    });
    if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
    const type = String(res.headers.get("content-type") || "");
    if (!type.startsWith("image/")) throw new Error("not an image");
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_BYTES) throw new Error("too big");
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
        total += chunk.length;
        if (total > MAX_BYTES) throw new Error("too big");
        chunks.push(Buffer.from(chunk));
    }
    const buf = Buffer.concat(chunks);
    const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50;
    const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
    if (buf.length < 1000 || (!isPng && !isJpg)) throw new Error("bad image");
    return buf;
}

const USAGE = "📸 Usage: .screenshot <website link>\nExample: .screenshot https://example.com\nPublic websites only, friend.";

module.exports = B.safe("screenshot", "Screenshot of a public website. Usage: .screenshot <url>", async (sock, msg, sender, args) => {
    const raw = (args || []).join(" ").trim();
    const m = raw.match(/https?:\/\/[^\s]+/i) || raw.match(/^[\w-]+(\.[\w-]+)+(\/\S*)?$/);
    if (!m) return B.send(sock, msg, sender, USAGE);
    let target = m[0];
    if (!/^https?:\/\//i.test(target)) target = "https://" + target;
    if (target.length > 500) return B.send(sock, msg, sender, "❌ That link is too long, friend.");

    const check = await validateTarget(target);
    if (check.error) {
        return B.send(sock, msg, sender, check.error === "dns"
            ? "❌ I could not find that website, friend. Check the link and try again."
            : "⛔ I can only screenshot public websites, friend — private or local addresses are blocked.");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    try {
        const buf = await fetchScreenshot(check.url);
        return await sock.sendMessage(sender, {
            image: buf,
            caption: `📸 ${check.host}`,
        }, { quoted: msg });
    } catch (e) {
        console.error("[screenshot] failed:", e && e.message);
        return B.send(sock, msg, sender, "❌ The screenshot failed, friend — the site may be slow or blocking screenshots. Try again in a bit.");
    }
});
module.exports.validateTarget = validateTarget;
module.exports.isPrivateIp = isPrivateIp;
module.exports.fetchScreenshot = fetchScreenshot;
