// .eval <expression> — owner only, RESTRICTED evaluator.
// Arbitrary JavaScript is refused even for the owner: no eval/Function/vm,
// no require/process/fs access. This is a hand-written tokenizer + parser
// that only understands numbers, + - * / % ** ^, comparisons, && || !,
// parentheses, constants (pi, e, tau) and whitelisted Math functions.
const B = require("../utils/bigPack");

const MAX_LEN = 200;
const MAX_DEPTH = 40;
const CONSTANTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2, true: true, false: false };
const FUNCTIONS = {
    sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
    round: Math.round, trunc: Math.trunc, sign: Math.sign,
    min: Math.min, max: Math.max, pow: Math.pow, hypot: Math.hypot,
    log: Math.log, log10: Math.log10, log2: Math.log2, exp: Math.exp,
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
};

function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (c === " " || c === "\t") { i++; continue; }
        if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] || ""))) {
            const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
            tokens.push({ type: "num", value: parseFloat(m[0]) });
            i += m[0].length;
            continue;
        }
        if (/[a-zA-Z_]/.test(c)) {
            const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(src.slice(i));
            tokens.push({ type: "ident", value: m[0].toLowerCase() });
            i += m[0].length;
            continue;
        }
        const two = src.slice(i, i + 2);
        if (["**", "==", "!=", "<=", ">=", "&&", "||"].includes(two)) {
            tokens.push({ type: "op", value: two });
            i += 2;
            continue;
        }
        if ("+-*/%^(),<>!".includes(c)) {
            tokens.push({ type: "op", value: c });
            i++;
            continue;
        }
        throw new Error(`"${c}" is not allowed`);
    }
    return tokens;
}

function evaluate(src) {
    if (typeof src !== "string" || !src.trim()) throw new Error("the expression is empty");
    if (src.length > MAX_LEN) throw new Error(`the expression is too long (max ${MAX_LEN} characters)`);
    const tokens = tokenize(src);
    let pos = 0, depth = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const isOp = (v) => peek() && peek().type === "op" && peek().value === v;
    const num = (v) => {
        if (typeof v !== "number") throw new Error("a number was expected");
        return v;
    };

    function parseExpr() { return parseOr(); }
    function parseOr() {
        let v = parseAnd();
        while (isOp("||")) { next(); const r = parseAnd(); v = Boolean(v) || Boolean(r); }
        return v;
    }
    function parseAnd() {
        let v = parseEquality();
        while (isOp("&&")) { next(); const r = parseEquality(); v = Boolean(v) && Boolean(r); }
        return v;
    }
    function parseEquality() {
        let v = parseComparison();
        while (isOp("==") || isOp("!=")) {
            const op = next().value, r = parseComparison();
            v = op === "==" ? v === r : v !== r;
        }
        return v;
    }
    function parseComparison() {
        let v = parseAdditive();
        while (isOp("<") || isOp("<=") || isOp(">") || isOp(">=")) {
            const op = next().value, r = parseAdditive();
            v = op === "<" ? num(v) < num(r) : op === "<=" ? num(v) <= num(r)
                : op === ">" ? num(v) > num(r) : num(v) >= num(r);
        }
        return v;
    }
    function parseAdditive() {
        let v = parseMultiplicative();
        while (isOp("+") || isOp("-")) {
            const op = next().value, r = parseMultiplicative();
            v = op === "+" ? num(v) + num(r) : num(v) - num(r);
        }
        return v;
    }
    function parseMultiplicative() {
        let v = parseUnary();
        while (isOp("*") || isOp("/") || isOp("%")) {
            const op = next().value, r = parseUnary();
            v = op === "*" ? num(v) * num(r) : op === "/" ? num(v) / num(r) : num(v) % num(r);
        }
        return v;
    }
    function parseUnary() {
        if (isOp("+")) { next(); return num(parseUnary()); }
        if (isOp("-")) { next(); return -num(parseUnary()); }
        if (isOp("!")) { next(); return !parseUnary(); }
        return parsePower();
    }
    function parsePower() {
        const base = parsePrimary();
        if (isOp("**") || isOp("^")) {
            next();
            return Math.pow(num(base), num(parseUnary())); // right-associative
        }
        return base;
    }
    function parsePrimary() {
        if (++depth > MAX_DEPTH) throw new Error("the expression is nested too deeply");
        try {
            const t = next();
            if (!t) throw new Error("the expression is incomplete");
            if (t.type === "num") return t.value;
            if (t.type === "op" && t.value === "(") {
                const v = parseExpr();
                if (!isOp(")")) throw new Error('")" is missing');
                next();
                return v;
            }
            if (t.type === "ident") {
                if (Object.prototype.hasOwnProperty.call(CONSTANTS, t.value)) return CONSTANTS[t.value];
                if (Object.prototype.hasOwnProperty.call(FUNCTIONS, t.value)) {
                    if (!isOp("(")) throw new Error(`"(" is required after ${t.value}`);
                    next();
                    const args = [];
                    if (!isOp(")")) {
                        args.push(num(parseExpr()));
                        while (isOp(",")) { next(); args.push(num(parseExpr())); }
                    }
                    if (!isOp(")")) throw new Error('")" is missing');
                    next();
                    if (!args.length) throw new Error(`${t.value} needs at least 1 number`);
                    return FUNCTIONS[t.value](...args);
                }
                throw new Error(`"${t.value}" is not allowed (only math functions/constants)`);
            }
            throw new Error(`"${t.value}" was not expected here`);
        } finally {
            depth--;
        }
    }

    const result = parseExpr();
    if (pos !== tokens.length) throw new Error("there is extra content at the end of the expression");
    return result;
}

function format(v) {
    if (typeof v === "boolean") return String(v);
    if (!Number.isFinite(v)) return Number.isNaN(v) ? "undefined (NaN)" : (v > 0 ? "∞" : "-∞");
    if (Number.isInteger(v)) return String(v);
    return String(parseFloat(v.toPrecision(12)));
}

const cmd = B.safe(
    "eval",
    "Owner only: safe math expression. Usage: .eval 2+3*4 (no JS code)",
    async (sock, msg, sender, args) => {
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const expr = args.join(" ").trim();
        if (!expr) {
            return B.send(sock, msg, sender,
                "Usage: .eval <math expression>\n" +
                "Examples: .eval 2+3*4 · .eval sqrt(144)+pow(2,10) · for 15% of 200 use .eval 200*15/100\n" +
                "ℹ️ Only math/simple expressions work — JavaScript code (require/process/fs) is disabled for security, even for the owner.");
        }
        try {
            const result = evaluate(expr);
            return B.send(sock, msg, sender, `🧮 ${expr} = *${format(result)}*`);
        } catch (e) {
            return B.send(sock, msg, sender, `❌ Invalid expression, friend: ${e.message}`);
        }
    }
);
cmd.evaluate = evaluate; // exposed for tests
module.exports = cmd;
