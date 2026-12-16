// .calc — safe calculator (hand-written expression parser, NO eval/Function).
// Usage: .calc <expression>
// Examples: .calc 2+3*4 | .calc (15% of 200) -> .calc 200*15/100 | .calc sqrt(144)+2^3
// Supports: + - * / % ^ ! parentheses, implicit multiply (2pi, 2(3+1)),
// constants pi/e/tau, functions sqrt sin cos tan asin acos atan log ln log10
// abs floor ceil round exp (trig in radians).
const B = require("../utils/bigPack");

const CONSTANTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };
const FUNCTIONS = {
    sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan,
    log: Math.log10, log10: Math.log10, ln: Math.log,
    abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
    round: Math.round, exp: Math.exp,
};

function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) { i++; continue; }
        if (/[0-9.]/.test(c)) {
            const m = src.slice(i).match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
            if (!m) throw new Error("bad number");
            tokens.push({ type: "num", value: parseFloat(m[0]) });
            i += m[0].length; continue;
        }
        if (/[A-Za-z]/.test(c)) {
            const m = src.slice(i).match(/^[A-Za-z][A-Za-z0-9]*/);
            tokens.push({ type: "ident", value: m[0].toLowerCase() });
            i += m[0].length; continue;
        }
        if (c === "*" && src[i + 1] === "*") { tokens.push({ type: "op", value: "^" }); i += 2; continue; }
        if ("+-*/%^!(),".includes(c)) { tokens.push({ type: "op", value: c }); i++; continue; }
        throw new Error("unexpected character: " + c);
    }
    return tokens;
}

function evaluate(input) {
    const src = String(input || "")
        .replace(/[×xX](?=\s*[\d(.])/g, "*")   // 2x3 / 2×3
        .replace(/÷/g, "/").replace(/−/g, "-").replace(/,/g, "");
    if (!src.trim()) throw new Error("empty");
    if (src.length > 200) throw new Error("too long");
    const tokens = tokenize(src);
    if (tokens.length > 100) throw new Error("too long");
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const isOp = (v) => peek() && peek().type === "op" && peek().value === v;

    function parseExpr() {
        let v = parseTerm();
        while (isOp("+") || isOp("-")) { const op = next().value; const r = parseTerm(); v = op === "+" ? v + r : v - r; }
        return v;
    }
    function parseTerm() {
        let v = parseUnary();
        for (;;) {
            if (isOp("*") || isOp("/") || isOp("%")) {
                const op = next().value; const r = parseUnary();
                if ((op === "/" || op === "%") && r === 0) throw new Error("division by zero");
                v = op === "*" ? v * r : op === "/" ? v / r : v % r;
            } else if (peek() && (peek().type === "num" || peek().type === "ident" || isOp("("))) {
                v = v * parseUnary(); // implicit multiplication: 2pi, 2(3), (2)(3)
            } else break;
        }
        return v;
    }
    function parseUnary() {
        if (isOp("-")) { next(); return -parseUnary(); }
        if (isOp("+")) { next(); return parseUnary(); }
        return parsePower();
    }
    function parsePower() {
        const base = parsePostfix();
        if (isOp("^")) { next(); return Math.pow(base, parseUnary()); } // right-assoc, allows 2^-3
        return base;
    }
    function parsePostfix() {
        let v = parsePrimary();
        while (isOp("!")) {
            next();
            if (v < 0 || !Number.isInteger(v) || v > 170) throw new Error("factorial needs integer 0-170");
            let f = 1; for (let k = 2; k <= v; k++) f *= k;
            v = f;
        }
        return v;
    }
    function parsePrimary() {
        const t = next();
        if (!t) throw new Error("unexpected end");
        if (t.type === "num") return t.value;
        if (t.type === "op" && t.value === "(") {
            const v = parseExpr();
            if (!isOp(")")) throw new Error("missing )");
            next(); return v;
        }
        if (t.type === "ident") {
            if (t.value in CONSTANTS) return CONSTANTS[t.value];
            if (t.value in FUNCTIONS) {
                if (!isOp("(")) throw new Error(t.value + " needs ( )");
                next();
                const arg = parseExpr();
                if (!isOp(")")) throw new Error("missing )");
                next();
                return FUNCTIONS[t.value](arg);
            }
            throw new Error("unknown name: " + t.value);
        }
        throw new Error("unexpected token");
    }

    const result = parseExpr();
    if (pos !== tokens.length) throw new Error("extra characters");
    if (typeof result !== "number" || Number.isNaN(result)) throw new Error("not a number");
    if (!Number.isFinite(result)) throw new Error("result too big (infinity)");
    return result;
}

function fmt(n) {
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
    const r = parseFloat(n.toPrecision(12));
    return String(r);
}

module.exports = B.safe("calc", "Calculator. Usage: .calc <expression> e.g. .calc sqrt(144)+2^3", async (sock, msg, sender, args) => {
    if (!args.length) {
        return B.send(sock, msg, sender, "Usage: .calc <expression>\nExamples:\n.calc 2+3*4\n.calc 200*15/100\n.calc sqrt(144)+2^3\n.calc 5!\n(+ - * / % ^ ! brackets, pi, e, sqrt/sin/cos/log — trig is in radians)");
    }
    const expr = args.join(" ");
    try {
        const result = evaluate(expr);
        return B.send(sock, msg, sender, `🧮 ${expr} = *${fmt(result)}*`);
    } catch (e) {
        return B.send(sock, msg, sender, `❌ Could not understand that expression (${e.message}).\nExample: .calc (2+3)*4`);
    }
});
module.exports.evaluate = evaluate;
