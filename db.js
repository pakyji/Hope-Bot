// db.js — Postgres (Neon) connection for the Hope Bot.
//
// When DATABASE_URL is set (Neon Postgres), memory and reminders live in
// the database so they survive redeploys and restarts. When it is not set,
// memory.js and tools.js fall back to their local JSON files.
// Never log the connection string — it contains the database password.

const { Pool } = require("pg");

let pool = null;

function isConfigured() {
    return Boolean(process.env.DATABASE_URL);
}

function getPool() {
    if (!pool) {
        if (!process.env.DATABASE_URL) return null;
        pool = new Pool({
            connectionString: process.env.DATABASE_URL,
            ssl: { rejectUnauthorized: false },
            max: 5,
        });
        pool.on("error", (err) => console.error("[db] Pool error:", err.message));
    }
    return pool;
}

async function query(text, params) {
    const p = getPool();
    if (!p) throw new Error("DATABASE_URL is not set");
    return p.query(text, params);
}

// Create the tables the bot needs, if they do not exist yet.
async function initDb() {
    const p = getPool();
    if (!p) return false;
    await p.query(`
        CREATE TABLE IF NOT EXISTS memory (
            key TEXT NOT NULL,
            group_jid TEXT NOT NULL DEFAULT '',
            text TEXT NOT NULL,
            added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (key, group_jid)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS memory_key_lower_idx
            ON memory (LOWER(key), group_jid);
        CREATE TABLE IF NOT EXISTS hope_conversation (
            id SERIAL PRIMARY KEY,
            group_jid TEXT NOT NULL DEFAULT '',
            sender TEXT NOT NULL DEFAULT '',
            direction TEXT NOT NULL,
            text TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS reminders (
            id TEXT PRIMARY KEY,
            text TEXT NOT NULL,
            when_at TIMESTAMPTZ NOT NULL,
            group_jid TEXT NOT NULL DEFAULT '',
            created_by TEXT NOT NULL DEFAULT '',
            sent BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
    `);
    return true;
}

module.exports = { isConfigured, getPool, query, initDb };
