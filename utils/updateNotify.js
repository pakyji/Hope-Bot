// updateNotify.js — once per version, notify Syndicate group after deploy.
const B = require("./bigPack");
let version = { version: "0", features: [] };
try { version = require("./version.json"); } catch (e) {}
function hookUpdateNotify(sock) {
    if (sock.__updateNotifyHooked) return; sock.__updateNotifyHooked = true;
    setTimeout(async () => {
        try {
            const st = B.bucket("updateNotify");
            if (st.notifiedVersion === version.version) return;
            const group = process.env.SYNDICATE_GROUP_JID || "";
            const text = `🚀 *HOPE BOT UPDATE v${version.version}*\n\n` +
                (version.features || []).map(f => "✅ " + f).join("\n") +
                `\n\n⚠️ Force update done — old commands are off, use the new ones.\nFull list: .help\nMenu: .menu`;
            await sock.sendMessage(group, { text });
            st.notifiedVersion = version.version; B.saveState();
            console.log("[updateNotify] sent v" + version.version);
        } catch (e) { console.error("[updateNotify] failed:", e.message); }
    }, 25000);
}
module.exports = { hookUpdateNotify };
