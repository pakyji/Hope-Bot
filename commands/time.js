// .time — current time by city/timezone (Intl, no API needed).
// Usage: .time                 -> main cities list
//        .time karachi | .time rome | .time Asia/Karachi (IANA zone)
const B = require("../utils/bigPack");

const CITIES = {
    karachi: "Asia/Karachi", lahore: "Asia/Karachi", islamabad: "Asia/Karachi",
    pakistan: "Asia/Karachi", rome: "Europe/Rome",
    roma: "Europe/Rome", italy: "Europe/Rome", italia: "Europe/Rome",
    milan: "Europe/Rome", riyadh: "Asia/Riyadh", saudi: "Asia/Riyadh",
    jeddah: "Asia/Riyadh", dubai: "Asia/Dubai", uae: "Asia/Dubai",
    london: "Europe/London", uk: "Europe/London", paris: "Europe/Paris",
    berlin: "Europe/Berlin", germany: "Europe/Berlin",
    delhi: "Asia/Kolkata", india: "Asia/Kolkata", mumbai: "Asia/Kolkata",
    dhaka: "Asia/Dhaka", kathmandu: "Asia/Kathmandu",
    newyork: "America/New_York", "new york": "America/New_York",
    toronto: "America/Toronto", sydney: "Australia/Sydney",
    tokyo: "Asia/Tokyo", beijing: "Asia/Shanghai", china: "Asia/Shanghai",
    istanbul: "Europe/Istanbul", turkey: "Europe/Istanbul",
    makkah: "Asia/Riyadh", mecca: "Asia/Riyadh", madina: "Asia/Riyadh",
    utc: "UTC", gmt: "UTC",
};

const DEFAULT_LIST = [
    ["🇵🇰 Karachi", "Asia/Karachi"],
    ["🇮🇹 Rome", "Europe/Rome"],
    ["🇸🇦 Riyadh", "Asia/Riyadh"],
    ["🇦🇪 Dubai", "Asia/Dubai"],
    ["🇬🇧 London", "Europe/London"],
    ["🇺🇸 New York", "America/New_York"],
];

function isValidZone(tz) {
    try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return true; }
    catch (e) { return false; }
}

function fmtZone(tz, date) {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: tz, weekday: "short", day: "2-digit", month: "short",
        year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
        hour12: true, timeZoneName: "shortOffset",
    }).format(date || new Date());
    return parts;
}

function resolveZone(input) {
    const key = String(input || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (CITIES[key]) return CITIES[key];
    const compact = key.replace(/\s/g, "");
    if (CITIES[compact]) return CITIES[compact];
    // Direct IANA name, e.g. Asia/Karachi — fix casing segment by segment.
    if (key.includes("/")) {
        const titled = key.split("/").map(s =>
            s.split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join("_")
        ).join("/");
        if (isValidZone(titled)) return titled;
        if (isValidZone(input.trim())) return input.trim();
    }
    return null;
}

module.exports = B.safe("time", "Current time. Usage: .time [city]", async (sock, msg, sender, args) => {
    const now = new Date();
    if (!args.length) {
        const lines = DEFAULT_LIST.map(([label, tz]) => `${label}: ${fmtZone(tz, now)}`);
        return B.send(sock, msg, sender, "🕐 *Current time*\n\n" + lines.join("\n") +
            "\n\nFor another city: .time <city>  (e.g. .time dubai)");
    }
    const input = args.join(" ");
    const tz = resolveZone(input);
    if (!tz) {
        return B.send(sock, msg, sender,
            `❌ No timezone found for "${input}", friend.\nTry: .time karachi / .time rome / .time dubai / .time Asia/Karachi`);
    }
    return B.send(sock, msg, sender, `🕐 *${input.trim()}* (${tz})\n${fmtZone(tz, now)}`);
});
module.exports.resolveZone = resolveZone;
module.exports.fmtZone = fmtZone;
