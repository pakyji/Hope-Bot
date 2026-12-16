// .tstickers <t.me/addstickers/<pack> link or pack name> —
// Professor only: download a Telegram sticker pack through the
// logged-in own account (.t first, then .t2). Sends a preview of
// the first stickers, then the whole pack as a ZIP document.
const B = require("../utils/bigPack");
const telegram = require("../utils/telegramBridge");

const PREVIEW_CAP = 10;

function parsePackName(raw) {
    const text = String(raw || "").trim();
    const link = text.match(/addstickers\/([A-Za-z0-9_]+)/i);
    if (link) return link[1];
    if (/^[A-Za-z0-9_]{3,64}$/.test(text)) return text;
    return "";
}

async function buildZip(pack) {
    const JSZip = require("jszip");
    const zip = new JSZip();
    pack.stickers.forEach((s, i) => {
        const name = "sticker-" + String(i + 1).padStart(3, "0") + "." + s.ext;
        zip.file(name, s.buffer);
    });
    if (pack.tgsCount) {
        zip.file("README.txt",
            pack.tgsCount + " sticker(s) in this pack are Telegram lottie (.tgs) files.\n" +
            "WhatsApp cannot show .tgs stickers; the original files are included as-is.\n");
    }
    return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

const command = B.safe("tstickers", "Download a Telegram sticker pack (Professor only): preview + ZIP. Usage: .tstickers <t.me/addstickers/<pack> link or pack name>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const shortName = parsePackName((args || []).join(" "));
    if (!shortName) {
        return B.send(sock, msg, sender, "Usage: .tstickers https://t.me/addstickers/<pack>\nor .tstickers <pack name>");
    }
    await B.send(sock, msg, sender, "✈️ Downloading sticker pack \"" + shortName + "\" from Telegram…");
    let pack = null, lastErr = null;
    for (const account of [telegram.account1, telegram.account2, telegram.account3]) {
        try { pack = await account.fetchStickerPack(shortName); break; }
        catch (e) {
            lastErr = e;
            // Only fall through to the second account when the first
            // simply is not logged in / not in own-account mode.
            if (!/not logged in|not in own-account mode/i.test(e.message)) break;
        }
    }
    if (!pack) {
        return B.send(sock, msg, sender, "❌ " + (lastErr ? lastErr.message : "Sticker pack download failed."));
    }
    const preview = pack.stickers.filter((s) => s.ext === "webp").slice(0, PREVIEW_CAP);
    for (const s of preview) {
        try { await sock.sendMessage(sender, { sticker: s.buffer }, { quoted: msg }); } catch (e) {}
        await new Promise((r) => setTimeout(r, 700));
    }
    const zip = await buildZip(pack);
    const notes = [];
    if (pack.skipped) notes.push(pack.skipped + " sticker(s) skipped (size limit)");
    if (pack.tgsCount) notes.push(pack.tgsCount + " lottie (.tgs) sticker(s) included as original files — WhatsApp cannot show them");
    const caption =
        "✈️ Sticker pack: " + pack.title + "\n" +
        "Downloaded " + pack.stickers.length + "/" + pack.total + " stickers" +
        (preview.length ? " · preview: first " + preview.length : "") +
        (notes.length ? "\n" + notes.join("\n") : "");
    await sock.sendMessage(sender, {
        document: zip,
        fileName: pack.shortName + "-stickers.zip",
        mimetype: "application/zip",
        caption,
    }, { quoted: msg });
});

command._parsePackName = parsePackName;
command._buildZip = buildZip;
module.exports = command;
