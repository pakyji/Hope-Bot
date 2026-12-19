// codeFile.js — turn code/text into a file: txt, code file, zip, pdf or png.
// Trigger: "gay is code ko pdf bna do" (code in same message or quoted reply).
const zlib = require("node:zlib");

const LANG_EXT = {
    javascript: "js", js: "js", node: "js", python: "py", py: "py",
    html: "html", css: "css", java: "java", c: "c", cpp: "cpp", "c++": "cpp",
    php: "php", json: "json", bash: "sh", sh: "sh", sql: "sql", ts: "ts",
    typescript: "ts", go: "go", rust: "rs", ruby: "rb", swift: "swift",
    kotlin: "kt", xml: "xml", yaml: "yaml", yml: "yaml",
};

function extractCode(text, msg) {
    const t = String(text || "");
    const block = t.match(/```(\w+)?\n?([\s\S]*?)```/);
    if (block && block[2].trim()) {
        return { code: block[2].replace(/\n$/, ""), lang: (block[1] || "").toLowerCase() };
    }
    // Quoted message text
    try {
        const m = msg?.message || {};
        const inner = m.ephemeralMessage?.message || m;
        const q = inner.extendedTextMessage?.contextInfo?.quotedMessage;
        const qt = q?.conversation || q?.extendedTextMessage?.text || "";
        const qb = String(qt).match(/```(\w+)?\n?([\s\S]*?)```/);
        if (qb && qb[2].trim()) return { code: qb[2].replace(/\n$/, ""), lang: (qb[1] || "").toLowerCase() };
        if (qt.trim()) return { code: qt.trim(), lang: "" };
    } catch (_e) {}
    // Inline after colon/newline
    const after = t.split(/:\s*\n|:\s+/).slice(1).join(":\n").trim();
    if (after.length > 20) return { code: after, lang: "" };
    return null;
}

function crc32(buf) {
    let table = crc32.table;
    if (!table) {
        table = crc32.table = [];
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            table[n] = c >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(filename, content) {
    const data = Buffer.from(content, "utf8");
    const name = Buffer.from(filename, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12);
    end.writeUInt32LE(local.length + name.length + data.length, 16);
    return Buffer.concat([local, name, data, central, name, end]);
}

function escPdf(s) {
    return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")
        .replace(/[^\x20-\x7e]/g, "?");
}

function makePdf(code) {
    const lines = [];
    for (const raw of code.split("\n")) {
        let line = raw.replace(/\t/g, "    ");
        while (line.length > 95) { lines.push(line.slice(0, 95)); line = line.slice(95); }
        lines.push(line);
    }
    const perPage = 52;
    const pages = [];
    for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
    if (!pages.length) pages.push([""]);
    const objects = [];
    const add = (s) => { objects.push(Buffer.isBuffer(s) ? s : Buffer.from(s, "latin1")); return objects.length; };
    const fontId = 3 + pages.length * 2;
    add("<< /Type /Catalog /Pages 2 0 R >>");
    add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`);
    pages.forEach((pageLines, i) => {
        const contentId = 4 + i * 2;
        add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
        let stream = "BT /F1 9 Tf 36 806 Td 13 TL\n";
        pageLines.forEach((l, j) => {
            stream += `${j ? "T*\n" : ""}(${escPdf(l)}) Tj\n`;
        });
        stream += "ET";
        const comp = zlib.deflateSync(Buffer.from(stream, "latin1"));
        add(Buffer.concat([Buffer.from(`<< /Length ${comp.length} /Filter /FlateDecode >>\nstream\n`, "latin1"), comp, Buffer.from("\nendstream", "latin1")]));
    });
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>");
    let out = Buffer.from("%PDF-1.4\n", "latin1");
    const offsets = [0];
    objects.forEach((obj, i) => {
        offsets.push(out.length);
        out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`, "latin1"), obj, Buffer.from("\nendobj\n", "latin1")]);
    });
    const xrefPos = out.length;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
    return Buffer.concat([out, Buffer.from(xref, "latin1")]);
}

function escXml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function makePng(code) {
    const sharp = require("sharp");
    let lines = code.split("\n").slice(0, 60);
    lines = lines.map((l) => l.replace(/\t/g, "    ").slice(0, 110));
    const w = Math.max(640, Math.min(1600, Math.max(...lines.map((l) => l.length), 10) * 9 + 48));
    const h = lines.length * 22 + 56;
    const tspans = lines.map((l, i) =>
        `<text x="24" y="${44 + i * 22}" font-family="monospace" font-size="15" fill="#e6edf3" xml:space="preserve">${escXml(l) || " "}</text>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
        `<rect width="100%" height="100%" rx="16" fill="#0d1117"/>` +
        `<circle cx="28" cy="24" r="7" fill="#ff5f57"/><circle cx="52" cy="24" r="7" fill="#febc2e"/><circle cx="76" cy="24" r="7" fill="#28c840"/>` +
        tspans + `</svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
}

const MIMES = {
    txt: "text/plain", pdf: "application/pdf", zip: "application/zip",
    png: "image/png", js: "text/javascript", py: "text/x-python",
    html: "text/html", css: "text/css", json: "application/json",
};

async function sendCodeFile(sock, msg, sender, text, format, wantedName) {
    const found = extractCode(text, msg);
    if (!found) {
        await sock.sendMessage(sender, {
            text: "Send the code — put it between ``` marks, or reply to the code message and say: gay make this a pdf (or zip / txt / png).",
        }, { quoted: msg });
        return true;
    }
    const ext = LANG_EXT[found.lang] || "txt";
    const base = "community-code";
    const safeName = wantedName && /^[A-Za-z0-9._-]{1,60}$/.test(wantedName) ? wantedName : null;
    let buffer, fileName, mimetype;
    if (format === "pdf") {
        buffer = makePdf(found.code); fileName = safeName || `${base}.pdf`; mimetype = MIMES.pdf;
    } else if (format === "zip") {
        buffer = makeZip(safeName ? `${safeName.replace(/\.zip$/i, "")}.${ext}` : `${base}.${ext}`, found.code); fileName = safeName || `${base}.zip`; mimetype = MIMES.zip;
    } else if (format === "png") {
        buffer = await makePng(found.code); fileName = safeName || `${base}.png`; mimetype = MIMES.png;
    } else if (format && format !== "txt" && /^[a-z0-9]{1,10}$/.test(format)) {
        buffer = Buffer.from(found.code, "utf8"); fileName = safeName || `${base}.${format}`;
        mimetype = MIMES[format] || "application/octet-stream";
    } else if (format === "code") {
        buffer = Buffer.from(found.code, "utf8"); fileName = `${base}.${ext}`;
        mimetype = MIMES[ext] || "text/plain";
    } else {
        buffer = Buffer.from(found.code, "utf8"); fileName = `${base}.txt`; mimetype = MIMES.txt;
    }
    if (format === "png") {
        await sock.sendMessage(sender, { image: buffer, caption: "🖼️ Your code image is ready" }, { quoted: msg });
    } else {
        await sock.sendMessage(sender, {
            document: buffer, fileName, mimetype,
            caption: `📄 ${fileName} is ready`,
        }, { quoted: msg });
    }
    console.log(`[codeFile] sent ${fileName} (${buffer.length} bytes)`);
    return true;
}

module.exports = { sendCodeFile, extractCode, makeZip, makePdf, makePng };
