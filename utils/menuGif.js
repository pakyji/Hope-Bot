// menuGif.js — LOCAL unlimited menu GIF generator. No external image
// service, no quota, no rate limit: every .menu renders a fresh animated
// poster on this server (sharp SVG -> bundled ffmpeg zoom/pan/pulse).
// Rotating styles/fonts/designs, never the same style twice in a row.
// A pre-generated pool in assets/menu-pool is the guaranteed fallback,
// so the GIF is never missing even if rendering fails.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

// Point fontconfig at the bundled fonts BEFORE sharp/librsvg loads, so
// text renders even on containers with no system fonts installed.
try {
    const fontDir = path.join(__dirname, "..", "assets", "fonts");
    if (fs.existsSync(fontDir) && !process.env.FONTCONFIG_FILE) {
        const conf = path.join(os.tmpdir(), "gay-fonts.conf");
        fs.writeFileSync(conf,
            `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd">` +
            `<fontconfig><dir>${fontDir}</dir><cachedir>${os.tmpdir()}/gay-fontcache</cachedir></fontconfig>`);
        process.env.FONTCONFIG_FILE = conf;
    }
} catch (e) { /* pool fallback still covers us */ }

// name, bg gradient [c1,c2,c3], accent, ink, motif, effect
const STYLES = [
    ["anime-fight",        ["#1a0533", "#5b21b6", "#ec4899"], "#fbbf24", "#ffffff", "burst",   "zoom"],
    ["fighting",     ["#0f0f0f", "#7f1d1d", "#dc2626"], "#facc15", "#ffffff", "burst",   "shake"],
    ["coding",       ["#020617", "#0f172a", "#164e63"], "#22d3ee", "#e2e8f0", "code",    "pan"],
    ["github",       ["#0d1117", "#161b22", "#21262d"], "#3fb950", "#f0f6fc", "grid",    "pan"],
    ["whatsapp",     ["#052e22", "#075e54", "#25d366"], "#dcf8c6", "#ffffff", "bubbles", "zoom"],
    ["Muse",         ["#0b0b1e", "#312e81", "#7c3aed"], "#c4b5fd", "#ffffff", "rings",   "pulse"],
    ["romantic",     ["#3b0a1e", "#9d174d", "#f59e0b"], "#fde68a", "#fff7ed", "hearts",  "zoom"],
    ["ghibli",       ["#0284c7", "#38bdf8", "#86efac"], "#fde047", "#ffffff", "hills",   "pan"],
    ["manga",        ["#111111", "#374151", "#9ca3af"], "#111111", "#111111", "burst",   "shake"],
    ["heroes",       ["#0a1128", "#1d4ed8", "#f97316"], "#fde047", "#ffffff", "rays",    "pulse"],
    ["marvel",       ["#1a0505", "#991b1b", "#2563eb"], "#facc15", "#ffffff", "skyline", "pulse"],
    ["cartoon",      ["#0284c7", "#38bdf8", "#fde047"], "#ef4444", "#ffffff", "bubbles", "zoom"],
    ["sasha",        ["#fdf2f8", "#f9a8d4", "#c084fc"], "#db2777", "#581c87", "hearts",  "zoom"],
    ["realistic",    ["#1e1b4b", "#9a3412", "#f59e0b"], "#fed7aa", "#fff7ed", "photo",   "zoom"],
    ["neon",         ["#030014", "#4c1d95", "#0891b2"], "#f0abfc", "#ffffff", "grid",    "pulse"],
    ["retro",        ["#292524", "#92400e", "#d97706"], "#fef3c7", "#fffbeb", "rays",    "pan"],
    ["3d",           ["#111827", "#6d28d9", "#db2777"], "#93c5fd", "#ffffff", "rings",   "pulse"],
    ["gradient",     ["#134e4a", "#0ea5e9", "#a855f7"], "#ffffff", "#ffffff", "waves",   "pan"],
    ["mafia",        ["#050505", "#1c1917", "#44403c"], "#b91c1c", "#e7e5e4", "skyline", "zoom"],
    ["gaming",       ["#0f0529", "#701a75", "#0e7490"], "#a3e635", "#ffffff", "grid",    "shake"],
    ["gold",         ["#1c1005", "#92400e", "#f59e0b"], "#fde68a", "#fffbeb", "rings",   "zoom"],
    ["ocean",        ["#082f49", "#0369a1", "#2dd4bf"], "#bae6fd", "#ffffff", "waves",   "pan"],
    ["fire",         ["#1a0500", "#9a3412", "#f97316"], "#fde047", "#fff7ed", "burst",   "pulse"],
    ["ice",          ["#0c1a2e", "#155e75", "#a5f3fc"], "#ffffff", "#f0f9ff", "stars",   "zoom"],
];
// Featured themed styles — picked ~70% of opens, never same twice in a row.
const FEATURED = ["anime-fight", "marvel", "ghibli", "manga", "gaming", "realistic"];
function pickStyleIndex(last) {
    const feat = STYLES.map((st, i) => FEATURED.includes(st[0]) ? i : -1).filter(i => i >= 0);
    let i;
    do {
        i = Math.random() < 0.7
            ? feat[Math.floor(Math.random() * feat.length)]
            : Math.floor(Math.random() * STYLES.length);
    } while (STYLES.length > 1 && i === last);
    return i;
}
const FONTS = [
    ["DejaVu Sans", "normal", "2"], ["DejaVu Serif", "normal", "1"],
    ["DejaVu Sans Mono", "normal", "0"], ["DejaVu Sans", "italic", "4"],
    ["DejaVu Serif", "italic", "3"], ["DejaVu Sans Mono", "normal", "6"],
];

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function esc(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }

function motif(kind, accent, rand) {
    const W = 1024, H = 1024; let out = "";
    if (kind === "burst" || kind === "rays") {
        for (let i = 0; i < 36; i++) {
            const a = (i / 36) * Math.PI * 2, r = 900;
            out += `<line x1="512" y1="470" x2="${512 + Math.cos(a) * r}" y2="${470 + Math.sin(a) * r}" stroke="${accent}" stroke-width="${i % 2 ? 3 : 10}" opacity="0.16"/>`;
        }
    } else if (kind === "rings") {
        for (let r = 120; r < 760; r += 64)
            out += `<circle cx="512" cy="470" r="${r}" fill="none" stroke="${accent}" stroke-width="3" opacity="${0.35 - r / 3000}"/>`;
    } else if (kind === "grid") {
        for (let x = 0; x <= W; x += 64) out += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="${accent}" stroke-width="1.5" opacity="0.14"/>`;
        for (let y = 0; y <= H; y += 64) out += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${accent}" stroke-width="1.5" opacity="0.14"/>`;
        for (let i = 0; i < 90; i++)
            out += `<rect x="${Math.floor(rand() * 16) * 64 + 6}" y="${Math.floor(rand() * 16) * 64 + 6}" width="52" height="52" rx="8" fill="${accent}" opacity="${0.08 + rand() * 0.3}"/>`;
    } else if (kind === "code") {
        for (let row = 0; row < 22; row++) {
            let x = 60 + rand() * 160;
            for (let seg = 0; seg < 4; seg++) {
                const w = 60 + rand() * 220;
                out += `<rect x="${x}" y="${40 + row * 44}" width="${w}" height="16" rx="8" fill="${accent}" opacity="${0.1 + rand() * 0.35}"/>`;
                x += w + 26; if (x > 900) break;
            }
        }
    } else if (kind === "bubbles") {
        for (let i = 0; i < 26; i++) {
            const x = rand() * W, y = rand() * H, r = 24 + rand() * 90;
            out += `<circle cx="${x}" cy="${y}" r="${r}" fill="${accent}" opacity="${0.06 + rand() * 0.16}"/>`;
        }
    } else if (kind === "hearts") {
        for (let i = 0; i < 22; i++) {
            const x = rand() * W, y = rand() * H, s = 0.5 + rand() * 1.4;
            out += `<path transform="translate(${x} ${y}) scale(${s})" d="M0 18 C -34 -14 -70 8 0 52 C 70 8 34 -14 0 18 Z" fill="${accent}" opacity="${0.12 + rand() * 0.3}"/>`;
        }
    } else if (kind === "hills" || kind === "waves") {
        for (let i = 0; i < 5; i++) {
            const y = 640 + i * 80, amp = 40 + rand() * 60;
            out += `<path d="M0 ${y} Q 256 ${y - amp} 512 ${y} T 1024 ${y} L1024 1024 L0 1024 Z" fill="${accent}" opacity="${0.1 + i * 0.07}"/>`;
        }
        out += `<circle cx="${180 + rand() * 640}" cy="190" r="86" fill="${accent}" opacity="0.5"/>`;
    } else if (kind === "skyline") {
        let x = 0;
        while (x < W) {
            const w = 60 + rand() * 110, h = 220 + rand() * 380;
            out += `<rect x="${x}" y="${H - h}" width="${w}" height="${h}" fill="#000000" opacity="0.45"/>`;
            for (let wy = H - h + 24; wy < H - 30; wy += 42)
                for (let wx = x + 12; wx < x + w - 16; wx += 30)
                    if (rand() > 0.45) out += `<rect x="${wx}" y="${wy}" width="13" height="17" fill="${accent}" opacity="${0.35 + rand() * 0.6}"/>`;
            x += w + 6;
        }
    } else if (kind === "photo") {
        out += `<ellipse cx="512" cy="380" rx="620" ry="420" fill="#ffffff" opacity="0.14"/>` +
               `<ellipse cx="300" cy="240" rx="380" ry="240" fill="#ffffff" opacity="0.12"/>`;
        for (let i = 0; i < 260; i++)
            out += `<circle cx="${rand() * W}" cy="${rand() * H}" r="${rand() * 2.2}" fill="#ffffff" opacity="${rand() * 0.25}"/>`;
    } else { // stars
        for (let i = 0; i < 170; i++)
            out += `<circle cx="${rand() * W}" cy="${rand() * H}" r="${0.8 + rand() * 3}" fill="${accent}" opacity="${0.25 + rand() * 0.75}"/>`;
    }
    // sparkle particles on every style, seeded => fresh each open
    for (let i = 0; i < 60; i++)
        out += `<circle cx="${rand() * W}" cy="${rand() * H}" r="${1 + rand() * 3.4}" fill="#ffffff" opacity="${0.15 + rand() * 0.6}"/>`;
    return out;
}

// ---- Detailed themed scenes (drawn, not just recolored) ----
function fighter(x, y, s, flip, fill, rim) {
    // humanoid anime fighter silhouette: spiky hair, headband, lunging punch
    return `<g transform="translate(${x} ${y}) scale(${flip * s} ${s})" stroke-linejoin="round">
<path d="M-46,-58 L-132,26 L-108,52 L-28,-6 Z" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<circle cx="-122" cy="42" r="21" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<path d="M-24,44 L-84,196 L-42,210 L8,92 L58,202 L100,186 L44,38 Z" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<path d="M-58,-74 Q0,-102 58,-74 L44,58 Q0,80 -44,58 Z" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<rect x="-46" y="34" width="92" height="17" fill="${rim}"/>
<path d="M42,-62 L152,-26 L204,-44 L214,-12 L158,16 L52,-8 Z" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<circle cx="216" cy="-28" r="25" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<circle cx="4" cy="-132" r="47" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<path d="M-44,-148 L-72,-208 L-30,-178 L-22,-238 L8,-186 L34,-242 L44,-184 L82,-218 L66,-162 L98,-176 L62,-132 L40,-158 L8,-140 L-24,-160 Z" fill="${fill}" stroke="${rim}" stroke-width="5"/>
<path d="M-42,-140 Q4,-158 50,-140 L50,-122 Q4,-138 -42,-122 Z" fill="${rim}"/>
<path d="M-42,-132 q-34,10 -44,44 M-40,-120 q-26,16 -30,46" fill="none" stroke="${rim}" stroke-width="7" stroke-linecap="round"/>
<path d="M14,-112 q16,-7 30,0" fill="none" stroke="${rim}" stroke-width="6" stroke-linecap="round"/>
</g>`;
}
function scene(name, accent, rand) {
    let o = "";
    if (name === "anime-fight" || name === "fighting") {
        // impact starburst centre
        let pts = "";
        for (let i = 0; i < 24; i++) {
            const a = i / 24 * Math.PI * 2, r = i % 2 ? 150 : 330;
            pts += `${512 + Math.cos(a) * r},${470 + Math.sin(a) * r} `;
        }
        o += `<polygon points="${pts}" fill="#facc15" opacity="0.55"/>`;
        // speed lines
        for (let i = 0; i < 70; i++) {
            const a = rand() * Math.PI * 2, r1 = 240 + rand() * 260, r2 = r1 + 90 + rand() * 260;
            o += `<line x1="${512 + Math.cos(a) * r1}" y1="${470 + Math.sin(a) * r1}" x2="${512 + Math.cos(a) * r2}" y2="${470 + Math.sin(a) * r2}" stroke="#ffffff" stroke-width="${2 + rand() * 5}" opacity="${0.35 + rand() * 0.55}"/>`;
        }
        // energy auras
        o += `<path d="M120,880 Q60,560 190,330 Q150,560 250,880 Z" fill="#ec4899" opacity="0.5"/>
              <path d="M904,880 Q964,560 834,330 Q874,560 774,880 Z" fill="#38bdf8" opacity="0.5"/>`;
        o += fighter(210, 695, 0.85, 1, "#160a2e", "#f472b6");
        o += fighter(814, 695, 0.85, -1, "#071a2e", "#38bdf8");
        // clash sparks + cracked ground
        for (let i = 0; i < 26; i++) {
            const a = rand() * Math.PI * 2, r = 30 + rand() * 130;
            o += `<circle cx="${512 + Math.cos(a) * r}" cy="${470 + Math.sin(a) * r}" r="${2 + rand() * 5}" fill="#fef08a"/>`;
        }
        o += `<path d="M60,930 L300,905 L430,935 L512,910 L610,940 L760,908 L964,932" fill="none" stroke="#000" stroke-width="7" opacity="0.6"/>
              <path d="M512,910 L470,970 M610,940 L660,985 M430,935 L390,980" stroke="#000" stroke-width="5" opacity="0.5"/>`;
    } else if (name === "marvel") {
        // red/blue diagonal split + halftone dots
        o += `<polygon points="0,0 1024,0 1024,420 0,760" fill="#dc2626" opacity="0.55"/>
              <polygon points="0,760 1024,420 1024,1024 0,1024" fill="#1d4ed8" opacity="0.55"/>
              <rect width="1024" height="1024" fill="url(#halftone)" opacity="0.5"/>`;
        // comic burst
        let pts = "";
        for (let i = 0; i < 20; i++) {
            const a = i / 20 * Math.PI * 2, r = i % 2 ? 175 : 300;
            pts += `${512 + Math.cos(a) * r},${440 + Math.sin(a) * r} `;
        }
        o += `<polygon points="${pts}" fill="#facc15" opacity="0.5" stroke="#111" stroke-width="6"/>`;
        // skyline
        let x = -10;
        while (x < 1024) {
            const w = 70 + rand() * 100, h = 180 + rand() * 300;
            o += `<rect x="${x}" y="${1024 - h}" width="${w}" height="${h}" fill="#0b1026" opacity="0.92" stroke="#000" stroke-width="3"/>`;
            for (let wy = 1024 - h + 22; wy < 990; wy += 40)
                for (let wx = x + 12; wx < x + w - 14; wx += 28)
                    if (rand() > 0.4) o += `<rect x="${wx}" y="${wy}" width="12" height="16" fill="#fde047" opacity="${0.5 + rand() * 0.5}"/>`;
            x += w + 4;
        }
        // caped hero silhouette on rooftop + shield rings
        o += `<g transform="translate(858 745) scale(0.72)">
<path d="M0,-170 C60,-150 78,-90 70,-20 L150,190 L60,150 L30,205 L0,150 L-30,205 L-60,150 L-150,190 L-70,-20 C-78,-90 -60,-150 0,-170 Z" fill="#0a0a18" stroke="#facc15" stroke-width="4"/>
<circle cx="0" cy="-185" r="34" fill="#0a0a18" stroke="#facc15" stroke-width="4"/>
<path d="M-34,-200 L-58,-245 L-18,-222 L0,-255 L18,-222 L58,-245 L34,-200 Z" fill="#0a0a18" stroke="#facc15" stroke-width="3"/>
</g>
<circle cx="150" cy="170" r="86" fill="#dc2626" stroke="#fff" stroke-width="10"/>
<circle cx="150" cy="170" r="54" fill="#f8fafc"/><circle cx="150" cy="170" r="34" fill="#1d4ed8"/>
<polygon points="150,144 158,164 179,164 162,177 168,198 150,185 132,198 138,177 121,164 142,164" fill="#fff"/>
<circle cx="880" cy="150" r="60" fill="none" stroke="#facc15" stroke-width="8" opacity="0.9"/>
<polygon points="880,105 892,138 927,138 899,159 909,193 880,172 851,193 861,159 833,138 868,138" fill="#facc15"/>`;
    } else if (name === "ghibli") {
        o += `<rect width="1024" height="1024" fill="#7dd3fc" opacity="0.35"/>
              <circle cx="862" cy="138" r="70" fill="#fef9c3" opacity="0.95"/>
              <circle cx="862" cy="138" r="112" fill="#fef9c3" opacity="0.3"/>`;
        const cloud = (cx, cy, s, op) => `<g fill="#ffffff" opacity="${op}">
            <ellipse cx="${cx}" cy="${cy}" rx="${150 * s}" ry="${52 * s}"/>
            <ellipse cx="${cx - 90 * s}" cy="${cy + 18 * s}" rx="${95 * s}" ry="${40 * s}"/>
            <ellipse cx="${cx + 95 * s}" cy="${cy + 16 * s}" rx="${105 * s}" ry="${44 * s}"/>
            <ellipse cx="${cx + 10 * s}" cy="${cy - 38 * s}" rx="${90 * s}" ry="${46 * s}"/></g>`;
        o += cloud(215, 128, 1.0, 0.95) + cloud(600, 88, 0.72, 0.85) + cloud(895, 315, 0.85, 0.9) + cloud(135, 385, 0.65, 0.8);
        // birds
        for (let i = 0; i < 7; i++) {
            const bx = 120 + rand() * 760, by = 90 + rand() * 260, s = 14 + rand() * 16;
            o += `<path d="M${bx - s},${by} Q${bx - s / 2},${by - s * 0.7} ${bx},${by} Q${bx + s / 2},${by - s * 0.7} ${bx + s},${by}" fill="none" stroke="#1e3a5f" stroke-width="4" stroke-linecap="round"/>`;
        }
        // rolling hills layers
        o += `<path d="M0,700 Q260,590 520,680 T1024,650 L1024,1024 L0,1024 Z" fill="#4ade80" opacity="0.75"/>
              <path d="M0,810 Q300,700 600,790 T1024,770 L1024,1024 L0,1024 Z" fill="#22c55e" opacity="0.85"/>
              <path d="M0,920 Q340,830 680,905 T1024,890 L1024,1024 L0,1024 Z" fill="#15803d"/>`;
        // house + tree
        o += `<g transform="translate(150 745)"><rect x="-62" y="0" width="124" height="92" fill="#fff7ed" stroke="#92400e" stroke-width="4"/>
              <polygon points="-78,4 0,-62 78,4" fill="#b91c1c" stroke="#7f1d1d" stroke-width="4"/>
              <rect x="-18" y="38" width="36" height="54" fill="#92400e"/><rect x="-48" y="20" width="26" height="26" fill="#fde047" stroke="#92400e" stroke-width="3"/>
              <rect x="26" y="20" width="26" height="26" fill="#fde047" stroke="#92400e" stroke-width="3"/></g>
              <g transform="translate(862 760)"><rect x="-11" y="20" width="22" height="110" fill="#78350f"/>
              <circle cx="0" cy="-30" r="78" fill="#166534"/><circle cx="-58" cy="8" r="52" fill="#15803d"/>
              <circle cx="58" cy="8" r="52" fill="#16a34a"/><circle cx="0" cy="-78" r="48" fill="#22c55e"/></g>`;
        // grass + flowers
        for (let i = 0; i < 90; i++) {
            const gx = rand() * 1024, gy = 880 + rand() * 130;
            o += `<path d="M${gx},${gy} q2,-15 7,-20 M${gx + 7},${gy} q-1,-13 -6,-18" stroke="#dcfce7" stroke-width="2.5" fill="none" opacity="0.75"/>`;
            if (rand() > 0.6) o += `<circle cx="${gx + 14}" cy="${gy - 18}" r="6" fill="${["#f9a8d4", "#fde047", "#ffffff"][i % 3]}"/>`;
        }
    } else if (name === "manga") {
        o += `<rect width="1024" height="1024" fill="#f4f4f5" opacity="0.92"/>
              <rect width="1024" height="1024" fill="url(#screentone)" opacity="0.55"/>`;
        // panels
        o += `<g stroke="#111" stroke-width="10" fill="none">
              <rect x="36" y="36" width="430" height="330" transform="rotate(-2 250 200)"/>
              <rect x="560" y="30" width="428" height="300" transform="rotate(1.5 770 180)"/>
              <rect x="40" y="705" width="380" height="283"/>
              <rect x="610" y="705" width="378" height="283" transform="rotate(-1.5 800 845)"/></g>`;
        // speed lines in top-left panel
        for (let i = 0; i < 34; i++) {
            const y = 50 + i * 9;
            o += `<line x1="50" y1="${y}" x2="${200 + rand() * 250}" y2="${y + (rand() * 30 - 15)}" stroke="#111" stroke-width="${1.5 + rand() * 3}" opacity="0.8"/>`;
        }
        // big eye close-up top-right
        o += `<g transform="translate(775 168) scale(0.82)"><path d="M-170,0 Q0,-130 170,0 Q0,105 -170,0 Z" fill="#fff" stroke="#111" stroke-width="9"/>
              <circle r="58" fill="#111"/><circle r="24" fill="#fff"/><circle cx="18" cy="-18" r="13" fill="#fff"/>
              <path d="M-170,-8 Q0,-150 170,-8" fill="none" stroke="#111" stroke-width="16"/>
              <path d="M-120,-72 l-26,-42 M-40,-102 l-10,-48 M50,-100 l14,-46 M125,-66 l30,-38" stroke="#111" stroke-width="9" stroke-linecap="round"/></g>`;
        // fighter silhouette bottom-left panel
        o += fighter(210, 845, 0.62, 1, "#111111", "#111111");
        // speech bubble bottom-right
        o += `<g transform="translate(800 835) scale(0.9)"><ellipse rx="150" ry="92" fill="#fff" stroke="#111" stroke-width="8"/>
              <polygon points="-70,72 -130,150 -28,84" fill="#fff" stroke="#111" stroke-width="7"/>
              <text y="18" text-anchor="middle" font-family="DejaVu Sans" font-size="64" font-weight="bold" fill="#111">!!</text></g>`;
        // ink splatter
        for (let i = 0; i < 40; i++)
            o += `<circle cx="${rand() * 1024}" cy="${rand() * 1024}" r="${1 + rand() * 6}" fill="#111" opacity="${0.3 + rand() * 0.7}"/>`;
    } else if (name === "gaming") {
        o += `<rect width="1024" height="1024" fill="url(#scanlines)" opacity="0.35"/>`;
        // perspective grid floor
        for (let i = -8; i <= 8; i++)
            o += `<line x1="512" y1="640" x2="${512 + i * 190}" y2="1024" stroke="#22d3ee" stroke-width="3" opacity="0.55"/>`;
        for (let i = 0; i < 7; i++) {
            const y = 660 + i * i * 9;
            o += `<line x1="0" y1="${y}" x2="1024" y2="${y}" stroke="#e879f9" stroke-width="3" opacity="${0.25 + i * 0.1}"/>`;
        }
        // HUD corner brackets
        const corner = (x, y, sx, sy) => `<path d="M${x + sx * 120},${y} L${x},${y} L${x},${y + sy * 120}" fill="none" stroke="#a3e635" stroke-width="10"/>`;
        o += corner(56, 56, 1, 1) + corner(968, 56, -1, 1) + corner(56, 968, 1, -1) + corner(968, 968, -1, -1);
        // health / mana bars
        o += `<g font-family="DejaVu Sans Mono" font-size="30" fill="#a3e635">
              <text x="84" y="128">HP</text><rect x="150" y="100" width="330" height="34" fill="none" stroke="#a3e635" stroke-width="4"/>
              <rect x="156" y="106" width="262" height="22" fill="#a3e635"/>
              <text x="84" y="188">MP</text><rect x="150" y="160" width="330" height="34" fill="none" stroke="#22d3ee" stroke-width="4"/>
              <rect x="156" y="166" width="196" height="22" fill="#22d3ee"/>
              <text x="760" y="128" fill="#facc15">LV 99</text>
              <text x="648" y="188" fill="#e879f9">SCORE 999999</text></g>`;
        // crosshair
        o += `<g stroke="#f43f5e" stroke-width="6" opacity="0.95"><circle cx="512" cy="470" r="86" fill="none"/>
              <line x1="512" y1="330" x2="512" y2="420"/><line x1="512" y1="520" x2="512" y2="610"/>
              <line x1="372" y1="470" x2="462" y2="470"/><line x1="562" y1="470" x2="652" y2="470"/></g>
              <circle cx="512" cy="470" r="7" fill="#f43f5e"/>`;
        // minimap + pixel blocks
        o += `<circle cx="872" cy="830" r="104" fill="#0f172a" opacity="0.85" stroke="#22d3ee" stroke-width="5"/>`;
        for (let i = 0; i < 5; i++)
            o += `<line x1="${800 + i * 36}" y1="745" x2="${800 + i * 36}" y2="915" stroke="#22d3ee" stroke-width="2" opacity="0.5"/>
                  <line x1="785" y1="${760 + i * 36}" x2="960" y2="${760 + i * 36}" stroke="#22d3ee" stroke-width="2" opacity="0.5"/>`;
        o += `<circle cx="872" cy="830" r="10" fill="#a3e635"/><circle cx="820" cy="790" r="8" fill="#f43f5e"/><circle cx="925" cy="875" r="8" fill="#facc15"/>`;
        for (let i = 0; i < 46; i++) {
            const px = Math.floor(rand() * 32) * 32, py = Math.floor(rand() * 32) * 32;
            o += `<rect x="${px}" y="${py}" width="26" height="26" fill="${["#a3e635", "#22d3ee", "#e879f9"][i % 3]}" opacity="${0.12 + rand() * 0.4}"/>`;
        }
        // controller silhouette bottom-left
        o += `<g transform="translate(205 845)"><path d="M-120,-52 Q0,-88 120,-52 L158,62 Q164,102 118,92 L62,52 L-62,52 L-118,92 Q-164,102 -158,62 Z" fill="#111827" stroke="#a3e635" stroke-width="6"/>
              <path d="M-92,-22 h22 v-22 h24 v22 h22 v24 h-22 v22 h-24 v-22 h-22 Z" fill="#a3e635"/>
              <circle cx="78" cy="-28" r="15" fill="#f43f5e"/><circle cx="118" cy="8" r="15" fill="#facc15"/>
              <circle cx="42" cy="8" r="15" fill="#22d3ee"/><circle cx="78" cy="42" r="15" fill="#e879f9"/></g>`;
    } else if (name === "realistic") {
        // photographic sunset mountains + lake
        o += `<circle cx="512" cy="470" r="108" fill="#ffedd5" opacity="0.98"/>
              <circle cx="512" cy="470" r="175" fill="#fdba74" opacity="0.4"/>
              <circle cx="512" cy="470" r="270" fill="#fb923c" opacity="0.18"/>`;
        for (let i = 0; i < 6; i++) { // soft clouds
            const cx = rand() * 1024, cy = 90 + rand() * 300;
            o += `<ellipse cx="${cx}" cy="${cy}" rx="${150 + rand() * 140}" ry="${15 + rand() * 13}" fill="#fecdd3" opacity="${0.16 + rand() * 0.2}"/>`;
        }
        const ridge = (base, amp, fill, op) => {
            let d = `M0,${base}`;
            for (let x = 0; x <= 1024; x += 128) d += ` L${x},${base - rand() * amp}`;
            return `<path d="${d} L1024,1024 L0,1024 Z" fill="${fill}" opacity="${op}"/>`;
        };
        o += ridge(640, 190, "#57534e", 0.65) + ridge(730, 170, "#44403c", 0.85) + ridge(830, 140, "#292524", 1);
        // lake reflection band
        o += `<rect x="0" y="880" width="1024" height="144" fill="#1c1917" opacity="0.55"/>`;
        for (let i = 0; i < 60; i++) {
            const lx = 330 + rand() * 370, ly = 890 + rand() * 120;
            o += `<line x1="${lx}" y1="${ly}" x2="${lx + 24 + rand() * 70}" y2="${ly}" stroke="#fdba74" stroke-width="3" opacity="${0.25 + rand() * 0.6}"/>`;
        }
        // pine trees foreground
        const pine = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" fill="#0c0a09">
            <polygon points="0,-190 52,-80 -52,-80"/><polygon points="0,-150 64,-30 -64,-30"/>
            <polygon points="0,-105 76,30 -76,30"/><rect x="-9" y="28" width="18" height="52"/></g>`;
        o += pine(90, 900, 1.25) + pine(190, 940, 0.9) + pine(935, 895, 1.35) + pine(835, 945, 0.85) + pine(60, 960, 0.8) + pine(975, 960, 0.8);
        // birds + lens flare + grain
        for (let i = 0; i < 6; i++) {
            const bx = 150 + rand() * 700, by = 140 + rand() * 200, s = 16 + rand() * 14;
            o += `<path d="M${bx - s},${by} Q${bx},${by - s * 0.8} ${bx + s},${by}" fill="none" stroke="#1c1917" stroke-width="4" stroke-linecap="round"/>`;
        }
        o += `<circle cx="760" cy="300" r="46" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.35"/>
              <circle cx="850" cy="380" r="26" fill="#ffffff" opacity="0.18"/>
              <circle cx="290" cy="620" r="34" fill="none" stroke="#fdba74" stroke-width="3" opacity="0.3"/>`;
        for (let i = 0; i < 420; i++)
            o += `<circle cx="${rand() * 1024}" cy="${rand() * 1024}" r="${rand() * 1.7}" fill="#ffffff" opacity="${rand() * 0.22}"/>`;
    }
    return o;
}

function posterSvg(style, font, seed) {
    const [name, colors, accent, ink, kind] = style;
    const [family, fstyle, spacing] = font;
    const rand = rng(seed);
    const angle = Math.floor(rand() * 360);
    const x2 = 512 + Math.cos(angle * Math.PI / 180) * 512, y2 = 512 + Math.sin(angle * Math.PI / 180) * 512;
    return `<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="bg" x1="${1024 - x2}" y1="${1024 - y2}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="${colors[0]}"/><stop offset="0.55" stop-color="${colors[1]}"/><stop offset="1" stop-color="${colors[2]}"/>
</linearGradient>
<radialGradient id="vig" cx="0.5" cy="0.46" r="0.75">
<stop offset="0.55" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.5"/>
</radialGradient>
<pattern id="halftone" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="7" cy="7" r="5" fill="#000000" opacity="0.35"/><circle cx="20" cy="20" r="3.4" fill="#ffffff" opacity="0.35"/></pattern>
<pattern id="screentone" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="3" fill="#111111"/><circle cx="14" cy="14" r="2" fill="#111111"/></pattern>
<pattern id="scanlines" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="3" fill="#000000"/></pattern>
</defs>
<rect width="1024" height="1024" fill="url(#bg)"/>
${motif(kind, accent, rand)}
<rect x="120" y="185" width="784" height="660" rx="44" fill="${["manga","sasha"].includes(name) ? "#ffffff" : "#000000"}" opacity="${["manga","sasha"].includes(name) ? "0.45" : "0.30"}"/>
${scene(name, accent, rand)}
<rect x="34" y="34" width="956" height="956" rx="36" fill="none" stroke="${accent}" stroke-width="5" opacity="0.85"/>
<rect x="52" y="52" width="920" height="920" rx="28" fill="none" stroke="${ink}" stroke-width="1.6" opacity="0.4"/>
<g font-family="${family}" font-style="${fstyle}" text-anchor="middle">
<text x="512" y="262" font-size="54" font-weight="bold" letter-spacing="18" fill="${accent}">${esc("THE SYNDICATE")}</text>
<line x1="362" y1="300" x2="662" y2="300" stroke="${accent}" stroke-width="3" opacity="0.8"/>
<text x="512" y="452" font-size="126" font-weight="bold" letter-spacing="${spacing}" fill="${ink}" stroke="#000000" stroke-width="3" stroke-opacity="0.35">${esc("HOPE BOT")}</text>
<text x="512" y="548" font-size="44" letter-spacing="10" fill="${accent}">${esc("✦ 218 COMMANDS ✦")}</text>
<text x="512" y="652" font-size="40" letter-spacing="3" fill="${ink}" opacity="0.95">${esc("AI  ·  MEDIA  ·  GROUP  ·  GAMES")}</text>
<text x="512" y="716" font-size="40" letter-spacing="3" fill="${ink}" opacity="0.95">${esc("TOOLS  ·  ECONOMY  ·  GIF MAKER")}</text>
<rect x="332" y="762" width="360" height="72" rx="36" fill="none" stroke="${accent}" stroke-width="3"/>
<text x="512" y="812" font-size="42" font-weight="bold" letter-spacing="4" fill="${ink}">${esc(".help")}</text>
<text x="512" y="922" font-size="36" letter-spacing="6" fill="${ink}" opacity="0.85">${esc("BY PROFESSOR")}</text>
</g>
<rect width="1024" height="1024" fill="url(#vig)"/>
</svg>`;
}

function run(bin, args, timeout) {
    return new Promise((res, rej) => execFile(bin, args, { timeout: timeout || 20000 },
        (e, so, se) => e ? rej(new Error(e.message + " " + String(se).slice(-200))) : res()));
}
function effectFilter(effect, frames) {
    const base = "scale=768:768,";
    if (effect === "shake") return base + `zoompan=z='1.10':d=${frames}:x='iw/2-(iw/zoom/2)+random(1)*7-3.5':y='ih/2-(ih/zoom/2)+random(1)*7-3.5':s=512x512:fps=24`;
    if (effect === "pan") return base + `zoompan=z='1.16':d=${frames}:x='(iw-iw/zoom)*on/${frames}':y='ih/2-(ih/zoom/2)':s=512x512:fps=24`;
    if (effect === "pulse") return base + `zoompan=z='1.08+0.05*sin(on/5)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=512x512:fps=24`;
    return base + `zoompan=z='min(1+0.0022*on,1.16)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=512x512:fps=24`;
}

// Render one fresh animated menu GIF (MP4, gifPlayback) fully locally.
async function renderMenuGif(styleIdx, fontIdx, seed) {
    const sharp = require("sharp");
    const style = STYLES[styleIdx % STYLES.length];
    const font = FONTS[fontIdx % FONTS.length];
    const svg = posterSvg(style, font, seed || (Date.now() ^ Math.floor(Math.random() * 1e9)));
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gay-menu-"));
    try {
        const inPath = path.join(tmp, "poster.png"), outPath = path.join(tmp, "menu.mp4");
        fs.writeFileSync(inPath, png);
        const bundled = path.join(__dirname, "..", "ffmpeg");
        const bin = fs.existsSync(bundled) ? bundled : "ffmpeg";
        await run(bin, ["-y", "-loop", "1", "-i", inPath, "-vf", effectFilter(style[5], 72),
            "-t", "3", "-an", "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "baseline",
            "-pix_fmt", "yuv420p", "-crf", "27", "-movflags", "+faststart", outPath]);
        return fs.readFileSync(outPath);
    } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {} }
}

const POOL_DIR = path.join(__dirname, "..", "assets", "menu-pool");
function poolFiles() {
    try { return fs.readdirSync(POOL_DIR).filter(f => f.endsWith(".mp4")).sort(); }
    catch (e) { return []; }
}
let lastPool = -1;
function poolGif() {
    const files = poolFiles();
    if (!files.length) return null;
    let i; do { i = Math.floor(Math.random() * files.length); } while (files.length > 1 && i === lastPool);
    lastPool = i;
    try { return { buffer: fs.readFileSync(path.join(POOL_DIR, files[i])), file: files[i] }; }
    catch (e) { return null; }
}

module.exports = { STYLES, FONTS, FEATURED, pickStyleIndex, posterSvg, renderMenuGif, poolGif, poolFiles };
