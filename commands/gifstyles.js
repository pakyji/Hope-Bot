const B = require("../utils/bigPack");
module.exports = B.safe("gifstyles", "List GIF maker styles", async (sock, msg, sender) => {
    const { STYLES } = require("./gifmaker");
    return B.send(sock, msg, sender, "🎞️ GIF styles: " + Object.keys(STYLES || {}).join(", ") + "\n\nUsage: .gifmaker <style> <prompt>");
});
