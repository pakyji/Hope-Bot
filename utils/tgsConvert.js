// tgsConvert.js — Telegram .tgs (gzipped Lottie JSON) -> WhatsApp
// animated WebP sticker (512x512, looped, target < 500 KB).
//
// Route (node-only, no puppeteer/chromium, no python): Skia's
// Skottie renderer via the canvaskit-wasm "full" WASM build renders
// each frame to raw RGBA, then the bundled ffmpeg (libwebp) encodes
// the frames as an animated WebP — the same encoder the webm sticker
// path already uses. CanvasKit is lazy-loaded on first use and
// cached, so a deployment without the package (autoupdate does not
// run npm install) simply returns null and callers fall back to the
// honest note instead of crashing.
//
// Caps: input <= 5 MB, inflated JSON <= 12 MB, at most 3 s sampled
// at <= 20 fps (<= 60 frames), overall deadline (default 30 s)
// checked between frames and passed to ffmpeg, conversions are
// serialised so parallel relays cannot spike memory. A render that
// comes out fully transparent (unsupported animation) returns null
// rather than sending a blank sticker. Never throws.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawn } = require("node:child_process");

const SIZE = 512;
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BYTES = 12 * 1024 * 1024;
const MAX_DURATION_S = 3;
const MAX_FPS = 20;
const MAX_FRAMES = 60;
const TARGET_BYTES = 500 * 1024;   // WhatsApp animated sticker target
const HARD_CAP_BYTES = 950 * 1024; // never return anything bigger

let canvasKitPromise = null;
function loadCanvasKit() {
    if (!canvasKitPromise) {
        canvasKitPromise = (async () => {
            // "full" build: the default lite build has no Skottie.
            const CanvasKitInit = require("canvaskit-wasm/full");
            const wasmDir = path.dirname(
                require.resolve("canvaskit-wasm/bin/full/canvaskit.wasm"));
            const CK = await CanvasKitInit({
                locateFile: (file) => path.join(wasmDir, file), // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
            });
            if (!CK || typeof CK.MakeAnimation !== "function") {
                throw new Error("CanvasKit build without Skottie");
            }
            return CK;
        })().catch((e) => {
            canvasKitPromise = null; // allow a later retry
            throw e;
        });
    }
    return canvasKitPromise;
}

// .tgs is gzip(JSON); accept a bare JSON buffer too. Returns
// { json, anim } or null when the payload is not a usable Lottie.
function parseTgs(buffer) {
    if (!buffer || !Buffer.isBuffer(buffer) || !buffer.length) return null;
    if (buffer.length > MAX_INPUT_BYTES) return null;
    let text;
    try {
        if (buffer[0] === 0x1f && buffer[1] === 0x8b) {
            text = zlib.gunzipSync(buffer, { maxOutputLength: MAX_JSON_BYTES }).toString("utf8");
        } else {
            text = buffer.toString("utf8");
        }
    } catch (_e) {
        return null;
    }
    let anim;
    try { anim = JSON.parse(text); } catch (_e) { return null; }
    if (!anim || typeof anim !== "object") return null;
    if (!Array.isArray(anim.layers) || !anim.layers.length) return null;
    const w = Number(anim.w), h = Number(anim.h);
    const fr = Number(anim.fr), ip = Number(anim.ip), op = Number(anim.op);
    if (!(w > 0) || !(h > 0) || !(fr > 0) || !(op > ip)) return null;
    return { json: text, anim, w, h, fr, ip, op };
}

function ffmpegBin() {
    const bundled = path.join(__dirname, "..", "ffmpeg");
    try { fs.chmodSync(bundled, 0o755); } catch (_e) {}
    return fs.existsSync(bundled) ? bundled : "ffmpeg";
}

// Encode raw RGBA frames (512x512 each, `step` keeps every Nth
// frame) as animated WebP via ffmpeg stdin -> temp file.
function encodeWebp(raw, frames, fps, quality, step, timeoutMs, codec) {
    return new Promise((resolve) => {
        const kept = Math.ceil(frames / step);
        let input = raw;
        if (step > 1) {
            const frameBytes = SIZE * SIZE * 4;
            input = Buffer.alloc(frameBytes * kept);
            for (let i = 0; i < kept; i++) {
                raw.copy(input, i * frameBytes, i * step * frameBytes, (i * step + 1) * frameBytes);
            }
        }
        const outPath = path.join(os.tmpdir(),
            `tgs-${Date.now()}-${Math.floor(Math.random() * 1e6)}.webp`);
        let done = false;
        const finish = (buf) => {
            if (done) return;
            done = true;
            try { fs.unlinkSync(outPath); } catch (_e) {}
            resolve(buf);
        };
        let proc;
        try {
            proc = spawn(ffmpegBin(), [
                "-y", "-f", "rawvideo", "-pix_fmt", "rgba",
                "-s", `${SIZE}x${SIZE}`, "-r", String(Math.max(1, Math.round(fps / step))),
                "-i", "pipe:0",
                "-c:v", codec || "libwebp_anim", "-loop", "0", "-q:v", String(quality),
                "-compression_level", "1", "-preset", "default", "-an", outPath,
            ], { stdio: ["pipe", "ignore", "ignore"] });
        } catch (_e) {
            return finish(null);
        }
        const timer = setTimeout(() => { try { proc.kill("SIGKILL"); } catch (_e) {} }, Math.max(1000, timeoutMs));
        proc.on("error", () => { clearTimeout(timer); finish(null); });
        proc.on("close", (code) => {
            clearTimeout(timer);
            if (code !== 0) {
                // Older ffmpeg without libwebp_anim: one retry with
                // the plain libwebp encoder before giving up.
                if (!codec) {
                    return encodeWebp(raw, frames, fps, quality, step, timeoutMs, "libwebp")
                        .then(finish);
                }
                return finish(null);
            }
            try { finish(fs.readFileSync(outPath)); } catch (_e) { finish(null); }
        });
        proc.stdin.on("error", () => {});
        proc.stdin.end(input);
    });
}

async function convertNow(buffer, opts) {
    const o = opts || {};
    const deadline = Date.now() + (Number(o.timeoutMs) > 0 ? Number(o.timeoutMs) : 30000);
    const target = Number(o.targetBytes) > 0 ? Number(o.targetBytes) : TARGET_BYTES;
    const parsed = parseTgs(buffer);
    if (!parsed) return null;

    let CK;
    try {
        CK = await Promise.race([
            loadCanvasKit(),
            new Promise((_, rej) => {
                const timer = setTimeout(() => rej(new Error("CanvasKit load timeout")),
                    Math.max(1000, deadline - Date.now()));
                if (timer.unref) timer.unref();
            }),
        ]);
    } catch (_e) {
        return null;
    }

    let animation = null, surface = null;
    try {
        animation = CK.MakeAnimation(parsed.json);
        if (!animation) return null;
        let duration = 0;
        try { duration = Number(animation.duration()) || 0; } catch (_e) {}
        if (!(duration > 0)) duration = (parsed.op - parsed.ip) / parsed.fr;
        if (!(duration > 0)) return null;

        const shown = Math.min(duration, MAX_DURATION_S);
        const fps = Math.min(MAX_FPS, Math.max(5, Math.round(parsed.fr)));
        const frames = Math.max(2, Math.min(MAX_FRAMES, Math.round(shown * fps)));
        // seek() takes 0..1 of the whole animation; when the source
        // is longer than the cap only the first MAX_DURATION_S show.
        const seekSpan = shown / duration;

        // Fit inside 512x512 keeping aspect, centred (Telegram
        // stickers are normally already 512x512).
        const scale = Math.min(SIZE / parsed.w, SIZE / parsed.h);
        const dw = Math.max(1, Math.round(parsed.w * scale));
        const dh = Math.max(1, Math.round(parsed.h * scale));
        const dx = Math.round((SIZE - dw) / 2);
        const dy = Math.round((SIZE - dh) / 2);

        surface = CK.MakeSurface(SIZE, SIZE);
        if (!surface) return null;
        const canvas = surface.getCanvas();
        const frameBytes = SIZE * SIZE * 4;
        const raw = Buffer.alloc(frameBytes * frames);
        let alphaSeen = 0;
        for (let i = 0; i < frames; i++) {
            if (Date.now() > deadline) return null;
            canvas.clear(CK.TRANSPARENT);
            animation.seek((i / frames) * seekSpan);
            animation.render(canvas, CK.LTRBRect(dx, dy, dx + dw, dy + dh));
            surface.flush();
            const img = surface.makeImageSnapshot();
            try {
                const px = img.readPixels(0, 0, {
                    width: SIZE, height: SIZE,
                    colorType: CK.ColorType.RGBA_8888,
                    alphaType: CK.AlphaType.Unpremul,
                    colorSpace: CK.ColorSpace.SRGB,
                });
                if (!px || px.length < frameBytes) return null;
                Buffer.from(px.buffer, px.byteOffset, frameBytes).copy(raw, i * frameBytes);
                if (!alphaSeen) {
                    for (let j = 3; j < frameBytes; j += 4 * 131) {
                        if (px[j] > 0) { alphaSeen = 1; break; }
                    }
                }
            } finally {
                try { img.delete(); } catch (_e) {}
            }
        }
        if (!alphaSeen) return null; // blank render — honest fallback

        // Quality / frame-rate ladder until the sticker fits the
        // WhatsApp target; keep the smallest under the hard cap.
        const attempts = [
            { quality: 80, step: 1 },
            { quality: 60, step: 1 },
            { quality: 40, step: 1 },
            { quality: 40, step: 2 },
            { quality: 25, step: 2 },
            { quality: 25, step: 3 },
        ];
        let best = null;
        for (const attempt of attempts) {
            const left = deadline - Date.now();
            if (left <= 500) break;
            const out = await encodeWebp(raw, frames, fps, attempt.quality, attempt.step, left);
            if (!out || !out.length) continue;
            if (out.length <= target) return out;
            if (out.length <= HARD_CAP_BYTES && (!best || out.length < best.length)) best = out;
        }
        return best;
    } catch (_e) {
        return null;
    } finally {
        try { if (animation) animation.delete(); } catch (_e) {}
        try { if (surface) surface.delete(); } catch (_e) {}
    }
}

// Serialise conversions: one WASM render + ffmpeg at a time keeps
// memory bounded when several accounts relay stickers together.
let queue = Promise.resolve();
function tgsToAnimatedSticker(buffer, opts) {
    const run = queue.then(() => convertNow(buffer, opts).catch(() => null));
    queue = run.then(() => {}, () => {});
    return run;
}

module.exports = {
    tgsToAnimatedSticker,
    // test hooks
    _parseTgs: parseTgs,
    _resetCanvasKit: () => { canvasKitPromise = null; },
};
