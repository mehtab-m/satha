// Tiny JSON-file store. Good enough for an MVP; swap for a real DB later.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'data');
const FILE = path.join(DIR, 'db.json');

const db = { users: [], sessions: {}, rides: [] };

try {
  if (fs.existsSync(FILE)) {
    const loaded = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    db.users = loaded.users || [];
    db.sessions = loaded.sessions || {};
    db.rides = loaded.rides || [];
  }
} catch (e) {
  console.warn('[store] could not read db.json, starting empty:', e.message);
}

// A ride that was live when the server stopped can't be resumed: nobody is tracking it.
for (const r of db.rides) {
  if (['searching', 'accepted', 'arrived', 'in_trip'].includes(r.status)) {
    r.status = 'cancelled';
    r.cancelledBy = 'system';
  }
}

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try {
      fs.mkdirSync(DIR, { recursive: true });
      // Keep the file small: only the latest 500 rides.
      if (db.rides.length > 500) db.rides.splice(0, db.rides.length - 500);
      fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
    } catch (e) {
      console.warn('[store] save failed:', e.message);
    }
  }, 250);
}

module.exports = { db, save };
