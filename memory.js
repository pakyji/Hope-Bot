// memory.js — memory store for the GAY agent.
//
// When DATABASE_URL is set, facts live in the Neon Postgres `memory`
// table so they survive redeploys and restarts. Otherwise they live in
// data/memory.json as before. Facts are scoped to a group (or global when
// no group is given) and are loaded into the agent's system prompt.
// No secrets belong here — only things group members asked the agent
// to remember.
//
// All functions are async. Callers must await them.

const fs = require("node:fs");
const path = require("node:path");
const db = require("./db");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const MEMORY_FILE = path.join(DATA_DIR, "memory.json");

function ensureDataDir() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadStore() {
    try {
        if (fs.existsSync(MEMORY_FILE)) {
            const data = JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
            if (data && Array.isArray(data.facts)) return data;
        }
    } catch (e) {
        console.error("[memory] Error reading memory.json:", e.message);
    }
    return { facts: [] };
}

function saveStore(store) {
    try {
        ensureDataDir();
        fs.writeFileSync(MEMORY_FILE, JSON.stringify(store, null, 2), "utf8");
    } catch (e) {
        console.error("[memory] Error writing memory.json:", e.message);
    }
}

// Add a fact, or update it if the same key already exists for the group.
// Returns the saved fact, or null when key/text is empty.
async function addFact(key, text, groupJid) {
    const k = String(key || "").replace(/[\r\n]+/g," ").slice(0,300).trim();
    const t = String(text || "").replace(/[\r\n]+/g," ").slice(0,300).trim();
    if (!k || !t) return null;
    const group = groupJid || "";
    const fact = { key: k, text: t, group, addedAt: new Date().toISOString() };
    if (db.isConfigured()) {
        try {
            const updated = await db.query(
                "UPDATE memory SET text = $1, key = $2, added_at = now() WHERE LOWER(key) = LOWER($2) AND group_jid = $3",
                [t, k, group]
            );
            if (updated.rowCount === 0) {
                await db.query(
                    "INSERT INTO memory (key, group_jid, text) VALUES ($1, $2, $3)",
                    [k, group, t]
                );
            }
            return fact;
        } catch (e) {
            console.error("[memory] Postgres addFact failed, using JSON file:", e.message);
        }
    }
    const store = loadStore();
    const existing = store.facts.findIndex((f) => f.key === k && (f.group || "") === group);
    if (existing >= 0) store.facts[existing] = fact;
    else store.facts.push(fact);
    saveStore(store);
    return fact;
}

// All facts visible in a group: that group's facts plus global ones.
async function listFacts(groupJid) {
    if (db.isConfigured()) {
        try {
            const res = await db.query(
                'SELECT key, text, group_jid AS "group", added_at AS "addedAt" FROM memory WHERE group_jid = \'\' OR group_jid = $1 ORDER BY added_at',
                [groupJid || ""]
            );
            return res.rows.map((r) => ({
                key: r.key,
                text: r.text,
                group: r.group || "",
                addedAt: r.addedAt instanceof Date ? r.addedAt.toISOString() : String(r.addedAt || ""),
            }));
        } catch (e) {
            console.error("[memory] Postgres listFacts failed, using JSON file:", e.message);
        }
    }
    const store = loadStore();
    if (!groupJid) return store.facts;
    return store.facts.filter((f) => !f.group || f.group === groupJid);
}

// Find one fact by key (case-insensitive) for a group.
async function findFact(key, groupJid) {
    const k = String(key || "").trim().toLowerCase();
    if (!k) return null;
    if (db.isConfigured()) {
        try {
            const res = await db.query(
                'SELECT key, text, group_jid AS "group", added_at AS "addedAt" FROM memory WHERE LOWER(key) = $1 AND (group_jid = \'\' OR group_jid = $2) ORDER BY added_at DESC LIMIT 1',
                [k, groupJid || ""]
            );
            if (!res.rows.length) return null;
            const r = res.rows[0];
            return {
                key: r.key,
                text: r.text,
                group: r.group || "",
                addedAt: r.addedAt instanceof Date ? r.addedAt.toISOString() : String(r.addedAt || ""),
            };
        } catch (e) {
            console.error("[memory] Postgres findFact failed, using JSON file:", e.message);
        }
    }
    const store = loadStore();
    return store.facts.find(
        (f) => f.key.toLowerCase() === k && (!groupJid || !f.group || f.group === groupJid)
    ) || null;
}

// Save one chat turn to Neon hope_conversation (members, baatein,
// plans — full history survives restarts). Fire-and-forget.
async function logConversation(sender, direction, text, groupJid) {
    if (!db.isConfigured()) return;
    const t = String(text || "").replace(/[\r\n]+/g, " ").slice(0, 1000).trim();
    if (!t) return;
    try {
        await db.query(
            "INSERT INTO hope_conversation (group_jid, sender, direction, text) VALUES ($1, $2, $3, $4)",
            [groupJid || "", String(sender || "").slice(0, 80), direction, t]
        );
        await db.query(
            "DELETE FROM hope_conversation WHERE id NOT IN (SELECT id FROM hope_conversation ORDER BY created_at DESC LIMIT 5000)"
        );
    } catch (e) {
        console.error("[memory] Postgres logConversation failed:", e.message);
    }
}

module.exports = { loadStore, saveStore, addFact, listFacts, findFact, logConversation };
