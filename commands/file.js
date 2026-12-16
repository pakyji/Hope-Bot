// file.js — .file pdf|zip|txt|png|code + code (or reply to code message)
const { sendCodeFile } = require("../utils/codeFile");

module.exports = {
    name: "file",
    description: "Convert code to pdf/zip/txt/png file",
    async execute(sock, msg, sender, args) {
        const raw = (args || []).join(" ");
        const nameM = raw.match(/^\s*([A-Za-z0-9_-]+)\.([a-z0-9]{1,10})\b/i);
        const extM = raw.match(/^\s*\.?([a-z0-9]{1,10})\b/i);
        const wantedName = nameM ? `${nameM[1]}.${nameM[2].toLowerCase()}` : null;
        const format = nameM ? nameM[2].toLowerCase() : (extM ? extM[1].toLowerCase() : "txt");
        // Rebuild full text so code block survives; args lost newlines in
        // some paths, so prefer the raw message text when available.
        const mtext = msg?.message?.conversation ||
            msg?.message?.extendedTextMessage?.text || raw;
        await sendCodeFile(sock, msg, sender, mtext, format, wantedName);
    },
};
