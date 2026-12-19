// .currency — live currency conversion (free keyless rate APIs).
// Usage: .currency 100 eur pkr | .currency eur pkr | .currency 50 usd to eur
// Primary: xe.com mid-market rate (public converter page, parsed live).
// Fallbacks, honestly labelled in the reply: open.er-api.com, then
// fawazahmed0 currency-api on jsDelivr. Never a hardcoded/fake rate:
// if every live source fails the user gets an honest error.
// Pair rates cached 5 minutes; reply always shows source + update time.
const B = require("../utils/bigPack");

const NAMES = {
    euro: "EUR", euros: "EUR", dollar: "USD", dollars: "USD",
    pound: "GBP", pounds: "GBP", dirham: "AED", riyal: "SAR",
    yen: "JPY", yuan: "CNY", rupee: "PKR", rupees: "PKR",
    "€": "EUR", "$": "USD", "£": "GBP",
};
const cache = new Map(); // base -> {at, rates, date}
const CACHE_MS = 5 * 60 * 1000;

// Returns {amount, from, to} or null — exported for tests.
function parseArgs(args) {
    const tokens = (args || []).join(" ").toLowerCase()
        .replace(/([a-z]{3})\/([a-z]{3})/g, "$1 $2")
        .split(/\s+/).filter(Boolean)
        .filter((t) => t !== "to" && t !== "in" && t !== "into");
    let amount = 1, codes = [];
    for (const t of tokens) {
        if (/^\d+(?:[.,]\d+)?$/.test(t)) {
            amount = parseFloat(t.replace(",", "."));
        } else if (NAMES[t]) {
            codes.push(NAMES[t]);
        } else if (/^[a-z]{3}$/.test(t)) {
            codes.push(t.toUpperCase());
        } else {
            return null;
        }
    }
    if (codes.length !== 2 || !(amount > 0) || amount > 1e12) return null;
    return { amount, from: codes[0], to: codes[1] };
}

async function fetchXeRate(from, to) {
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) throw new Error("bad currency code");
    const url = `https://www.xe.com/currencyconverter/convert/?Amount=1&From=${from}&To=${to}`;
    const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(20000),
        headers: {
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chlondon/130 Safari/537.36",
            "Accept-Language": "en-US",
        },
    });
    if (!res.ok) throw new Error(`xe HTTP ${res.status}`);
    const html = await res.text();
    const m = html.match(new RegExp(`1 ${from} = ([0-9][0-9,]*\\.[0-9]+) ${to}`)); // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- input is escaped or validated to ^[A-Z]{3}$ before use
    if (!m) throw new Error("xe rate not found");
    const rate = parseFloat(m[1].replace(/,/g, ""));
    if (!(rate > 0)) throw new Error("xe bad rate");
    const dm = html.slice(m.index, m.index + 400)
        .match(/([A-Z][a-z]{2} \d{1,2}, \d{4}, \d{2}:\d{2} UTC)/);
    return { rate, date: dm ? dm[1] : "", source: "xe.com" };
}

async function fetchRate(from, to) {
    const key = `${from}/${to}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit;
    let out = null, unsupported = false;
    try { out = await fetchXeRate(from, to); } catch (_e) { /* fall through */ }
    if (!out) {
        try {
            const d = await B.fetchJson(`https://open.er-api.com/v6/latest/${from}`);
            if (d && d.result === "success" && d.rates && d.rates[to]) {
                out = { rate: d.rates[to], date: String(d.time_last_update_utc || "").slice(0, 16), source: "open.er-api.com" };
            } else if (d && d.result === "error") unsupported = true;
        } catch (_e) { /* fall through */ }
    }
    if (!out && !unsupported) {
        try {
            const lower = from.toLowerCase();
            const d = await B.fetchJson(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${lower}.json`);
            const r = d && d[lower] && d[lower][to.toLowerCase()];
            if (r) out = { rate: r, date: d.date || "", source: "currency-api (jsDelivr)" };
        } catch (_e) { /* honest error below */ }
    }
    if (!out) return unsupported ? { unsupported: true } : null;
    out.at = Date.now();
    cache.set(key, out);
    return out;
}

function fmt(n, digits) {
    return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

const USAGE = "💱 Usage: .currency <amount> <from> <to>\n" +
    "Examples:\n.currency 100 eur pkr\n.currency eur pkr\n.currency 50 usd to eur\n" +
    "Use 3-letter codes: EUR, USD, GBP, PKR, INR, AED, SAR...";

module.exports = B.safe("currency", "Live currency conversion. Usage: .currency 100 eur pkr", async (sock, msg, sender, args) => {
    const parsed = parseArgs(args);
    if (!parsed) return B.send(sock, msg, sender, USAGE);
    const { amount, from, to } = parsed;
    if (from === to) return B.send(sock, msg, sender, `💱 ${fmt(amount, 2)} ${from} = *${fmt(amount, 2)} ${to}* — same currency, friend.`);
    try {
        const data = await fetchRate(from, to);
        if (!data) throw new Error("all rate sources failed");
        if (data.unsupported) {
            return B.send(sock, msg, sender, `❌ I do not know that currency code, friend. Check the 3-letter codes.\n${USAGE}`);
        }
        const rate = data.rate;
        const result = amount * rate;
        const rateText = rate >= 0.01 ? fmt(rate, 4) : rate.toPrecision(4);
        return B.send(sock, msg, sender,
            `💱 ${fmt(amount, 2)} ${from} = *${fmt(result, 2)} ${to}*\n` +
            `Rate: 1 ${from} = ${rateText} ${to}\nLive rate from ${data.source || "exchange API"}${data.date ? `, updated ${data.date}` : ""}`);
    } catch (e) {
        console.error("[currency] failed:", e && e.message);
        return B.send(sock, msg, sender, "❌ Currency rates are not answering right now, friend. Try again in a bit.");
    }
});
module.exports.parseArgs = parseArgs;
module.exports.fetchRate = fetchRate;
module.exports.fetchXeRate = fetchXeRate;
