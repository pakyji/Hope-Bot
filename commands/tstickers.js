// .tstickers <t.me/addstickers/<pack> link or pack name> —
// Professor only: download a Telegram sticker pack through the
// logged-in own account (.t first, then .t2, then .t3) and send
// every sticker in the pack one by one as a WhatsApp sticker.
// No ZIP, no preview cap — the whole pack. Oversize stickers are
// compressed into WhatsApp's sticker limits by the bridge.
const B = require("../utils/bigPack");
const telegram = require("../utils/telegramBridge");

function parsePackName(raw) {
    const text = String(raw || "").trim();
    const link = text.match(/addstickers\/([A-Za-z0-9_]+)/i);
    if (link) return link[1];
    if (/^[A-Za-z0-9_]{3,64}$/.test(text)) return text;
    return "";
}

const command = B.safe("tstickers", "Download a Telegram sticker pack and send every sticker one by one (Professor only). Usage: .tstickers <t.me/addstickers/<pack> link or pack name>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const shortName = parsePackName((args || []).join(" "));
    if (!shortName) {
        return B.send(sock, msg, sender, "Usage: .tstickers https://t.me/addstickers/<pack>\nor .tstickers <pack name>");
    }
    let sent = 0, sendFailed = 0, announced = false;
    const onPack = async ({ title, total }) => {
        announced = true;
        await B.send(sock, msg, sender,
            "\u2708\ufe0f Sticker pack \"" + title + "\" \u2014 " + total + " stickers. Sending them one by one\u2026");
    };
    const onSticker = async (sticker) => {
        try {
            await sock.sendMessage(sender, { sticker: sticker.buffer }, { quoted: msg });
            sent++;
        } catch (e) { sendFailed++; }
    };
    let pack = null, lastErr = null;
    for (const account of [telegram.account1, telegram.account2, telegram.account3]) {
        try {
            pack = await account.fetchStickerPack(shortName, { onPack, onSticker });
            break;
        } catch (e) {
            lastErr = e;
            // Only fall through to the next account when this one
            // simply is not logged in / not in own-account mode,
            // and nothing was announced or sent yet.
            if (announced || sent || !/not logged in|not in own-account mode/i.test(e.message)) break;
        }
    }
    if (!pack) {
        return B.send(sock, msg, sender, "\u274c " + (lastErr ? lastErr.message : "Sticker pack download failed."));
    }
    // Fallback for a bridge build without streaming callbacks.
    if (!announced) {
        await onPack({ title: pack.title, total: pack.total });
        for (const sticker of pack.stickers) await onSticker(sticker);
    }
    const failed = (pack.failed || 0) + sendFailed;
    await B.send(sock, msg, sender,
        "\u2705 Done \u2014 sent " + sent + "/" + pack.total + " stickers from \"" + pack.title + "\"." +
        (failed ? "\n" + failed + " sticker(s) could not be converted or sent and were skipped." : ""));
});

command._parsePackName = parsePackName;
module.exports = command;
