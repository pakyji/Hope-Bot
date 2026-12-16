// .pdf2text — extract the text from a quoted PDF document.
// Usage: reply to a PDF with .pdf2text (or send the PDF with the
// caption .pdf2text). Long text is sent as a .txt file.
const B = require("../utils/bigPack");
const { findNode, pdfText, MAX_PDF_BYTES } = require("../utils/convertText");

module.exports = B.safe("pdf2text", "PDF to text. Usage: reply to a PDF with .pdf2text", async (sock, msg, sender, args) => {
    const quoted = B.quotedMessage ? B.quotedMessage(msg) : null;
    const found = findNode(quoted && quoted.message, ["documentMessage"]) ||
                  findNode(msg.message, ["documentMessage"]);
    const node = found && found.node;
    const mime = String((node && node.mimetype) || "").toLowerCase();
    const name = String((node && node.fileName) || "").toLowerCase();
    if (!node || (mime !== "application/pdf" && !name.endsWith(".pdf"))) {
        return B.send(sock, msg, sender,
            "Usage: reply to a PDF document and type .pdf2text\n" +
            "Example: quote a PDF + .pdf2text");
    }
    if (Number(node.fileLength || 0) > MAX_PDF_BYTES) {
        return B.send(sock, msg, sender, "This PDF is bigger than 10MB, I cannot read it.");
    }
    let buffer = null;
    try { buffer = await B.downloadQuoted(sock, msg); } catch (e) { buffer = null; }
    if (!buffer || !buffer.length) {
        return B.send(sock, msg, sender, "I could not download that PDF. Send it again and reply with .pdf2text.");
    }
    let out;
    try { out = await pdfText(buffer); } catch (e) {
        console.log("[pdf2text] parse failed:", e.message);
        return B.send(sock, msg, sender, "I could not read that PDF — it may be scanned images or protected.");
    }
    if (!out.text) {
        return B.send(sock, msg, sender, "No text found in that PDF — it may be scanned images. Try .ocr2 on a page photo.");
    }
    const head = `PDF text${out.pages ? ` (${out.pages} page${out.pages === 1 ? "" : "s"})` : ""}:\n\n`;
    if (head.length + out.text.length <= 5500) {
        return B.send(sock, msg, sender, head + out.text);
    }
    await sock.sendMessage(sender, {
        document: Buffer.from(out.text, "utf8"),
        mimetype: "text/plain",
        fileName: (name.replace(/\.pdf$/i, "") || "pdf") + ".txt",
        caption: head.trim() + " Full text is in this file.",
    }, { quoted: msg });
});
