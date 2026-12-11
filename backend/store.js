// Tiny store: everything lives in memory as one small object and is written through to
//   - Postgres, when DATABASE_URL is set (hosted servers wipe their own disk on every restart)
//   - backend/data/db.json otherwise (local development)
// Good enough for an MVP; swap for real tables later.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'data');
const FILE = path.join(DIR, 'db.json');
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
const kind = DATABASE_URL ? 'postgres' : 'file';

const db = { users: [], sessions: {}, rides: [] };
let pool = null;

function adopt(loaded) {
  db.users = loaded.users || [];
  db.sessions = loaded.sessions || {};
  db.rides = loaded.rides || [];
}

// Keep it small: only the latest 500 rides.
function snapshot(pretty) {
  if (db.rides.length > 500) db.rides.splice(0, db.rides.length - 500);
  return JSON.stringify(db, null, pretty ? 2 : 0);
}

async function write() {
  if (pool) {
    await pool.query(
      `INSERT INTO satha_store (id, data, updated_at) VALUES (1, $1, now())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [snapshot(false)]
    );
  } else {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(FILE, snapshot(true));
  }
}

let timer = null; // a save is scheduled
let dirty = false; // memory is ahead of what is stored
let writing = null; // the write in flight, if any

// One write at a time; changes made while it runs go out in the next one.
function flush() {
  if (writing) return writing;
  writing = (async () => {
    while (dirty) {
      dirty = false;
      try {
        await write();
      } catch (e) {
        console.warn('[store] save failed, will retry:', e.message);
        dirty = true;
        retryLater();
        return;
      }
    }
  })().finally(() => {
    writing = null;
  });
  return writing;
}

function schedule(ms) {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, ms);
}
const retryLater = () => schedule(3000);

function save() {
  dirty = true;
  schedule(250);
}

// Loads what was stored. The server calls this once before it starts listening.
async function init() {
  if (DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: DATABASE_URL, max: 2, connectionTimeoutMillis: 20000 });
    // A dropped idle connection must not take the server down; the next query reconnects.
    pool.on('error', (e) => console.warn('[store] database connection lost:', e.message));
    await pool.query(
      `CREATE TABLE IF NOT EXISTS satha_store (
         id integer PRIMARY KEY,
         data text NOT NULL,
         updated_at timestamptz NOT NULL DEFAULT now()
       )`
    );
    const found = await pool.query('SELECT data FROM satha_store WHERE id = 1');
    if (found.rows[0]) adopt(JSON.parse(found.rows[0].data));
  } else {
    try {
      if (fs.existsSync(FILE)) adopt(JSON.parse(fs.readFileSync(FILE, 'utf8')));
    } catch (e) {
      console.warn('[store] could not read db.json, starting empty:', e.message);
    }
  }

  // A ride that was live when the server stopped can't be resumed: nobody is tracking it.
  let changed = false;
  for (const r of db.rides) {
    if (['searching', 'accepted', 'arrived', 'in_trip'].includes(r.status)) {
      r.status = 'cancelled';
      r.cancelledBy = 'system';
      changed = true;
    }
  }
  if (changed) save();
}

// Writes out anything pending. Called when the server is told to stop.
async function close() {
  clearTimeout(timer);
  timer = null;
  if (writing) await writing;
  if (dirty) {
    try {
      dirty = false;
      await write();
    } catch (e) {
      console.warn('[store] last save failed:', e.message);
    }
  }
  if (pool) await pool.end().catch(() => {});
}

module.exports = { db, save, init, close, kind };
