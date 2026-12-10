// System-generated ("demo") truck drivers.
// They make offers a little above the recommended fare and, if accepted, drive the
// real road route so the citizen app can be tested on one device. Every bot carries
// isBot: true so the app can badge it clearly as not-a-real-driver.
const crypto = require('crypto');
const geo = require('./geo');

const PROFILES = [
  { name: 'Khalid Al Mansoori', nameAr: 'خالد المنصوري', plate: 'R 48213', type: 'flatbed' },
  { name: 'Rashid Al Falasi', nameAr: 'راشد الفلاسي', plate: 'K 70455', type: 'hydraulic' },
  { name: 'Imran Sheikh', nameAr: 'عمران شيخ', plate: 'M 31908', type: 'flatbed' },
  { name: 'Suhail Al Marri', nameAr: 'سهيل المري', plate: 'T 96120', type: 'winch' },
  { name: 'Bilal Ahmed', nameAr: 'بلال أحمد', plate: 'D 15734', type: 'flatbed' },
  { name: 'Yousef Al Hammadi', nameAr: 'يوسف الحمادي', plate: 'H 62087', type: 'hydraulic' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round5 = (n) => Math.round(n / 5) * 5;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

// Small deterministic generator so idle trucks on the home map don't jump on every poll.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

module.exports = function createBots({ emitRide, emitLocation, setStatus, isLive }) {
  const sims = new Map(); // rideId -> token
  const offered = new Map(); // rideId -> how many bot offers so far

  function driverCard(i) {
    const p = PROFILES[i % PROFILES.length];
    return {
      id: 'bot_' + (i % PROFILES.length),
      name: p.name,
      nameAr: p.nameAr,
      phone: null,
      rating: +rand(4.5, 4.9).toFixed(1),
      trips: Math.round(rand(120, 900)),
      truck: { plate: p.plate, type: p.type },
      isBot: true,
    };
  }

  function addOffer(ride, multiplier) {
    if (ride.status !== 'searching') return;
    const n = offered.get(ride.id) || 0;
    if (n >= 6) return;
    offered.set(ride.id, n + 1);

    const start = Math.floor(Math.random() * PROFILES.length);
    const used = ride.offers.map((o) => o.driverId);
    let card = null;
    for (let k = 0; k < PROFILES.length; k++) {
      const c = driverCard(start + k);
      if (!used.includes(c.id)) {
        card = c;
        break;
      }
    }
    if (!card) return;

    const distKm = rand(0.8, 4.5);
    const pos = geo.offsetPoint(ride.pickup, distKm, rand(0, 360));
    // A little above what the app recommends (or matching a citizen who already bid higher).
    const base = Math.max(ride.recommendedFare, ride.offeredFare);
    let fare = round5(base * multiplier);
    if (fare <= ride.recommendedFare) fare = ride.recommendedFare + 5;

    ride.offers.push({
      id: crypto.randomUUID(),
      driverId: card.id,
      driver: card,
      fare,
      etaMin: Math.max(2, Math.ceil((distKm * 1.35) / 0.55)),
      distanceKm: +(distKm * 1.35).toFixed(1),
      lat: pos.lat,
      lng: pos.lng,
      createdAt: Date.now(),
      status: 'pending',
    });
    emitRide(ride);
  }

  function scheduleOffers(ride) {
    offered.set(ride.id, 0);
    const plan = [
      [3500, rand(1.04, 1.1)],
      [8000, rand(1.12, 1.2)],
      [13500, rand(1.2, 1.3)],
    ];
    for (const [delay, m] of plan) setTimeout(() => addOffer(ride, m), delay);
  }

  // Declined every system offer? Send one more so the list is never left empty for long.
  function onOfferDeclined(ride) {
    const pendingBots = ride.offers.filter((o) => o.status === 'pending' && o.driver.isBot).length;
    if (pendingBots === 0) setTimeout(() => addOffer(ride, rand(1.05, 1.25)), 6000);
  }

  async function drive(ride, coords, alive) {
    if (!coords || coords.length < 2) return;
    const pts = coords.map(([lat, lng]) => ({ lat, lng }));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + geo.haversineKm(pts[i - 1], pts[i]);
    const total = cum[cum.length - 1];
    if (total < 0.02) return;
    // Sped up: a few km takes under 90 seconds, so a test doesn't take half an hour.
    const seconds = Math.round(clamp(total * 14, 30, 90));
    let seg = 1;
    for (let t = 0; t <= seconds; t++) {
      if (!alive()) return;
      const d = (total * t) / seconds;
      while (seg < pts.length - 1 && cum[seg] < d) seg++;
      const a = pts[seg - 1];
      const b = pts[seg];
      const span = cum[seg] - cum[seg - 1] || 1;
      const f = clamp((d - cum[seg - 1]) / span, 0, 1);
      const loc = {
        lat: a.lat + (b.lat - a.lat) * f,
        lng: a.lng + (b.lng - a.lng) * f,
        heading: geo.bearing(a, b),
      };
      emitLocation(ride, loc);
      await sleep(1000);
    }
  }

  async function startTrip(ride, offer) {
    const token = crypto.randomUUID();
    sims.set(ride.id, token);
    const alive = () => sims.get(ride.id) === token && isLive(ride);
    try {
      const toPickup = await geo.route({ lat: offer.lat, lng: offer.lng }, ride.pickup);
      await drive(ride, toPickup.coords, alive);
      if (!alive()) return;
      setStatus(ride, 'arrived');
      await sleep(7000);
      if (!alive()) return;
      setStatus(ride, 'in_trip');
      const toDrop = await geo.route(ride.pickup, ride.dropoff);
      await drive(ride, toDrop.coords, alive);
      if (!alive()) return;
      setStatus(ride, 'completed');
    } finally {
      if (sims.get(ride.id) === token) sims.delete(ride.id);
      offered.delete(ride.id);
    }
  }

  // Idle system trucks shown around the citizen before they request anything.
  function nearbyTrucks(center) {
    const cell = Math.round(center.lat * 50) * 100003 + Math.round(center.lng * 50);
    const rnd = seeded(cell);
    const drift = Date.now() / 60000;
    const out = [];
    for (let i = 0; i < 5; i++) {
      const dist = 0.6 + rnd() * 3.4;
      const ang = rnd() * 360 + drift * (4 + i * 2);
      const p = geo.offsetPoint(center, dist, ang);
      out.push({ id: 'bot_idle_' + i, lat: p.lat, lng: p.lng, heading: (ang + 90) % 360, isBot: true });
    }
    return out;
  }

  return { scheduleOffers, onOfferDeclined, startTrip, nearbyTrucks };
};
