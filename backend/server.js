// Satha (سطحة) — MVP backend
// REST for actions, Socket.IO for live pushes (new requests, offers, truck location).
const express = require('express');
const http = require('http');
const cors = require('cors');
const crypto = require('crypto');
const os = require('os');
const { Server } = require('socket.io');

const store = require('./store');
const geo = require('./geo');
const createBots = require('./bots');

const PORT = Number(process.env.PORT || 4000);
const RADIUS_KM = Number(process.env.NEARBY_RADIUS_KM || 25); // how far a request is shown to drivers
const BOTS_ENABLED = process.env.BOTS !== 'off'; // BOTS=off → only real drivers
const LIVE = ['accepted', 'arrived', 'in_trip'];
const ACTIVE = ['searching', ...LIVE];
const NEXT_STATUS = { accepted: 'arrived', arrived: 'in_trip', in_trip: 'completed' };

const { db } = store;
const app = express();
app.use(cors());
app.use(express.json({ limit: '200kb' }));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// ---------------------------------------------------------------- helpers
const round5 = (n) => Math.round(n / 5) * 5;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const point = (p) => ({ lat: Number(p.lat), lng: Number(p.lng) });
const fail = (res, status, error, message) => res.status(status).json({ error, message });

// Dubai-style recovery pricing: call-out fee + per km, never below AED 100.
const recommendFare = (km) => Math.max(100, round5(90 + 4.5 * km));
const minFareFor = (recommended) => Math.max(60, round5(recommended * 0.6));

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return { salt, hash };
}

const normPhone = (p) => String(p || '').replace(/[^\d+]/g, '');

function ratingOf(u) {
  return u.ratingCount ? +(u.ratingSum / u.ratingCount).toFixed(1) : 5;
}

function publicUser(u) {
  return {
    id: u.id,
    role: u.role,
    name: u.name,
    phone: u.phone,
    truck: u.truck || null,
    rating: ratingOf(u),
    trips: db.rides.filter(
      (r) => r.status === 'completed' && (u.role === 'driver' ? r.driverId === u.id : r.citizenId === u.id)
    ).length,
  };
}

const findUser = (id) => db.users.find((u) => u.id === id);
const findRide = (id) => db.rides.find((r) => r.id === id);
const activeRideOfCitizen = (id) => db.rides.find((r) => r.citizenId === id && ACTIVE.includes(r.status));
const activeRideOfDriver = (id) => db.rides.find((r) => r.driverId === id && LIVE.includes(r.status));

// ---------------------------------------------------------------- driver presence (memory only)
const presence = new Map(); // driverId -> { onDuty, lat, lng, heading, updatedAt, sockets:Set }

function presenceOf(id) {
  if (!presence.has(id)) {
    presence.set(id, { onDuty: false, lat: null, lng: null, heading: 0, updatedAt: 0, sockets: new Set() });
  }
  return presence.get(id);
}

const hasLocation = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
const isAvailable = (id) => {
  const p = presence.get(id);
  return !!(p && p.onDuty && p.sockets.size > 0 && hasLocation(p) && !activeRideOfDriver(id));
};

// ---------------------------------------------------------------- ride views
function baseRide(r) {
  return {
    id: r.id,
    status: r.status,
    pickup: r.pickup,
    dropoff: r.dropoff,
    vehicle: r.vehicle,
    distanceKm: r.distanceKm,
    durationMin: r.durationMin,
    recommendedFare: r.recommendedFare,
    minFare: r.minFare,
    offeredFare: r.offeredFare,
    finalFare: r.finalFare || null,
    createdAt: r.createdAt,
    acceptedAt: r.acceptedAt || null,
    arrivedAt: r.arrivedAt || null,
    startedAt: r.startedAt || null,
    completedAt: r.completedAt || null,
    cancelledBy: r.cancelledBy || null,
    rated: r.rated || null,
  };
}

function rideForCitizen(r) {
  return {
    ...baseRide(r),
    offers: r.offers
      .filter((o) => o.status === 'pending')
      .map((o) => ({
        id: o.id,
        fare: o.fare,
        etaMin: o.etaMin,
        distanceKm: o.distanceKm,
        lat: o.lat,
        lng: o.lng,
        createdAt: o.createdAt,
        driver: { ...o.driver, phone: null },
      })),
    driver: r.driver || null,
    driverLoc: r.driverLoc || null,
  };
}

function rideForDriver(r, driverId) {
  const mine = [...r.offers].reverse().find((o) => o.driverId === driverId);
  const p = presence.get(driverId);
  const assigned = r.driverId === driverId;
  const citizen = findUser(r.citizenId);
  return {
    ...baseRide(r),
    citizen: {
      name: citizen ? citizen.name : 'Citizen',
      phone: assigned && citizen ? citizen.phone : null,
    },
    myOffer: mine ? { id: mine.id, fare: mine.fare, status: mine.status } : null,
    toPickupKm: hasLocation(p) ? +(geo.haversineKm(p, r.pickup) * 1.3).toFixed(1) : null,
    assigned,
  };
}

function emitRide(ride) {
  io.to('user:' + ride.citizenId).emit('ride:update', rideForCitizen(ride));
  if (ride.driverId && !String(ride.driverId).startsWith('bot_')) {
    io.to('user:' + ride.driverId).emit('ride:update', rideForDriver(ride, ride.driverId));
  }
}

function emitLocation(ride, loc) {
  ride.driverLoc = { lat: loc.lat, lng: loc.lng, heading: loc.heading || 0, at: Date.now() };
  io.to('user:' + ride.citizenId).emit('ride:location', { rideId: ride.id, ...ride.driverLoc });
}

function setStatus(ride, status) {
  ride.status = status;
  const now = Date.now();
  if (status === 'arrived') ride.arrivedAt = now;
  if (status === 'in_trip') ride.startedAt = now;
  if (status === 'completed') ride.completedAt = now;
  store.save();
  emitRide(ride);
}

const bots = createBots({
  emitRide,
  emitLocation,
  setStatus,
  isLive: (ride) => LIVE.includes(ride.status),
});

function notifyNearbyDrivers(ride, event = 'request:new') {
  for (const [driverId] of presence) {
    if (!isAvailable(driverId)) continue;
    if (geo.haversineKm(presence.get(driverId), ride.pickup) > RADIUS_KM) continue;
    io.to('user:' + driverId).emit(event, rideForDriver(ride, driverId));
  }
}

function openRequestsFor(driverId) {
  const p = presence.get(driverId);
  if (!p || !p.onDuty || !hasLocation(p) || activeRideOfDriver(driverId)) return [];
  return db.rides
    .filter((r) => r.status === 'searching' && geo.haversineKm(p, r.pickup) <= RADIUS_KM)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => rideForDriver(r, driverId));
}

// ---------------------------------------------------------------- auth
function auth(req, res, next) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = token && findUser(db.sessions[token]);
  if (!user) return fail(res, 401, 'unauthorized', 'Please sign in again.');
  req.user = user;
  req.token = token;
  next();
}
const only = (role) => (req, res, next) =>
  req.user.role === role ? next() : fail(res, 403, 'forbidden', 'This action is not available for your account type.');

function newSession(user) {
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = user.id;
  store.save();
  return token;
}

app.get('/api/health', (req, res) =>
  res.json({ ok: true, name: 'satha', bots: BOTS_ENABLED, radiusKm: RADIUS_KM, storage: store.kind })
);

// Someone opening the server address in a browser gets an answer instead of a bare 404.
app.get('/', (req, res) =>
  res.type('text/plain').send('Satha API is running. This address is for the mobile app; open the app to use it.\n')
);

app.post('/api/auth/register', (req, res) => {
  const { role, name, password, truck } = req.body || {};
  const phone = normPhone(req.body && req.body.phone);
  if (!['citizen', 'driver'].includes(role)) return fail(res, 400, 'bad_role', 'Choose citizen or driver.');
  if (!name || String(name).trim().length < 2) return fail(res, 400, 'bad_name', 'Enter your full name.');
  if (phone.replace(/\D/g, '').length < 7) return fail(res, 400, 'bad_phone', 'Enter a valid mobile number.');
  if (!password || String(password).length < 4) return fail(res, 400, 'bad_password', 'Password needs at least 4 characters.');
  if (role === 'driver' && (!truck || !String(truck.plate || '').trim())) {
    return fail(res, 400, 'bad_truck', 'Enter your truck plate number.');
  }
  if (db.users.some((u) => u.phone === phone && u.role === role)) {
    return fail(res, 409, 'phone_taken', 'This number is already registered. Sign in instead.');
  }
  const { salt, hash } = hashPassword(password);
  const user = {
    id: crypto.randomUUID(),
    role,
    name: String(name).trim().slice(0, 60),
    phone,
    salt,
    hash,
    truck:
      role === 'driver'
        ? {
            plate: String(truck.plate).trim().toUpperCase().slice(0, 14),
            type: ['flatbed', 'hydraulic', 'winch'].includes(truck.type) ? truck.type : 'flatbed',
          }
        : null,
    ratingSum: 0,
    ratingCount: 0,
    createdAt: Date.now(),
  };
  db.users.push(user);
  res.json({ token: newSession(user), user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { role, password } = req.body || {};
  const phone = normPhone(req.body && req.body.phone);
  const user = db.users.find((u) => u.phone === phone && u.role === role);
  if (!user || hashPassword(password || '', user.salt).hash !== user.hash) {
    return fail(res, 401, 'bad_credentials', 'Wrong mobile number or password.');
  }
  res.json({ token: newSession(user), user: publicUser(user) });
});

app.post('/api/auth/logout', auth, (req, res) => {
  delete db.sessions[req.token];
  if (req.user.role === 'driver') presenceOf(req.user.id).onDuty = false;
  store.save();
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => {
  const u = req.user;
  if (u.role === 'citizen') {
    const ride = activeRideOfCitizen(u.id);
    return res.json({ user: publicUser(u), activeRide: ride ? rideForCitizen(ride) : null });
  }
  const ride = activeRideOfDriver(u.id);
  res.json({
    user: publicUser(u),
    activeRide: ride ? rideForDriver(ride, u.id) : null,
    onDuty: presenceOf(u.id).onDuty,
  });
});

// ---------------------------------------------------------------- maps
app.get('/api/geo/search', auth, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ results: [] });
  const near = { lat: Number(req.query.lat), lng: Number(req.query.lng) };
  res.json({ results: await geo.search(q, near, req.query.lang === 'ar' ? 'ar' : 'en') });
});

app.get('/api/geo/reverse', auth, async (req, res) => {
  const p = { lat: Number(req.query.lat), lng: Number(req.query.lng) };
  if (!geo.validPoint(p)) return fail(res, 400, 'bad_point', 'Invalid location.');
  res.json(await geo.reverse(p, req.query.lang === 'ar' ? 'ar' : 'en'));
});

app.get('/api/geo/route', auth, async (req, res) => {
  const from = { lat: Number(req.query.flat), lng: Number(req.query.flng) };
  const to = { lat: Number(req.query.tlat), lng: Number(req.query.tlng) };
  if (!geo.validPoint(from) || !geo.validPoint(to)) return fail(res, 400, 'bad_point', 'Invalid location.');
  res.json(await geo.route(from, to));
});

// Trip preview before requesting: road distance, time and the app's recommended fare.
app.get('/api/estimate', auth, async (req, res) => {
  const from = { lat: Number(req.query.plat), lng: Number(req.query.plng) };
  const to = { lat: Number(req.query.dlat), lng: Number(req.query.dlng) };
  if (!geo.validPoint(from) || !geo.validPoint(to)) return fail(res, 400, 'bad_point', 'Invalid location.');
  const r = await geo.route(from, to);
  const recommendedFare = recommendFare(r.distanceKm);
  res.json({ ...r, recommendedFare, minFare: minFareFor(recommendedFare) });
});

// Trucks shown on the citizen's home map.
app.get('/api/drivers/nearby', auth, (req, res) => {
  const center = { lat: Number(req.query.lat), lng: Number(req.query.lng) };
  if (!geo.validPoint(center)) return res.json({ drivers: [] });
  const real = [];
  for (const [id, p] of presence) {
    if (!isAvailable(id)) continue;
    if (geo.haversineKm(p, center) > RADIUS_KM) continue;
    real.push({ id, lat: p.lat, lng: p.lng, heading: p.heading || 0, isBot: false });
  }
  res.json({ drivers: BOTS_ENABLED ? real.concat(bots.nearbyTrucks(center)) : real });
});

// ---------------------------------------------------------------- citizen: rides
app.post('/api/rides', auth, only('citizen'), async (req, res) => {
  if (activeRideOfCitizen(req.user.id)) {
    return fail(res, 409, 'active_ride_exists', 'You already have a request in progress.');
  }
  const { pickup, dropoff, vehicle, offeredFare } = req.body || {};
  if (!geo.validPoint(pickup) || !geo.validPoint(dropoff)) {
    return fail(res, 400, 'bad_point', 'Pickup and drop-off locations are required.');
  }
  const from = point(pickup);
  const to = point(dropoff);
  const est = await geo.route(from, to);
  const recommendedFare = recommendFare(est.distanceKm);
  const minFare = minFareFor(recommendedFare);
  const ride = {
    id: crypto.randomUUID(),
    citizenId: req.user.id,
    status: 'searching',
    pickup: { ...from, name: String(pickup.name || '').slice(0, 120), address: String(pickup.address || '').slice(0, 200) },
    dropoff: { ...to, name: String(dropoff.name || '').slice(0, 120), address: String(dropoff.address || '').slice(0, 200) },
    vehicle: {
      type: String((vehicle && vehicle.type) || 'sedan').slice(0, 20),
      issue: String((vehicle && vehicle.issue) || 'breakdown').slice(0, 20),
      note: String((vehicle && vehicle.note) || '').slice(0, 200),
    },
    distanceKm: est.distanceKm,
    durationMin: est.durationMin,
    recommendedFare,
    minFare,
    offeredFare: clamp(round5(Number(offeredFare) || recommendedFare), minFare, 20000),
    offers: [],
    driverId: null,
    driver: null,
    driverLoc: null,
    createdAt: Date.now(),
  };
  db.rides.push(ride);
  store.save();
  res.json({ ride: rideForCitizen(ride) });
  notifyNearbyDrivers(ride);
  if (BOTS_ENABLED) bots.scheduleOffers(ride);
});

app.get('/api/rides/history', auth, (req, res) => {
  const u = req.user;
  const mine = db.rides
    .filter((r) => (u.role === 'driver' ? r.driverId === u.id : r.citizenId === u.id))
    .filter((r) => ['completed', 'cancelled'].includes(r.status))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 30)
    .map((r) => (u.role === 'driver' ? rideForDriver(r, u.id) : rideForCitizen(r)));
  res.json({ rides: mine });
});

// Citizen changes their own offered fare while searching (inDrive-style "raise fare").
app.post('/api/rides/:id/fare', auth, only('citizen'), (req, res) => {
  const ride = findRide(req.params.id);
  if (!ride || ride.citizenId !== req.user.id) return fail(res, 404, 'not_found', 'Request not found.');
  if (ride.status !== 'searching') return fail(res, 409, 'request_closed', 'This request is no longer open.');
  ride.offeredFare = clamp(round5(Number(req.body && req.body.offeredFare) || ride.offeredFare), ride.minFare, 20000);
  store.save();
  emitRide(ride);
  notifyNearbyDrivers(ride, 'request:update');
  res.json({ ride: rideForCitizen(ride) });
});

app.post('/api/rides/:id/offers/:offerId/accept', auth, only('citizen'), (req, res) => {
  const ride = findRide(req.params.id);
  if (!ride || ride.citizenId !== req.user.id) return fail(res, 404, 'not_found', 'Request not found.');
  if (ride.status !== 'searching') return fail(res, 409, 'request_closed', 'This request is no longer open.');
  const offer = ride.offers.find((o) => o.id === req.params.offerId && o.status === 'pending');
  if (!offer) return fail(res, 404, 'offer_gone', 'This offer is no longer available.');

  if (!offer.driver.isBot && !isAvailable(offer.driverId)) {
    offer.status = 'expired';
    emitRide(ride);
    return fail(res, 409, 'driver_unavailable', 'This driver just went offline. Pick another offer.');
  }

  const p = presence.get(offer.driverId);
  ride.status = 'accepted';
  ride.acceptedAt = Date.now();
  ride.driverId = offer.driverId;
  ride.driver = offer.driver;
  ride.finalFare = offer.fare;
  ride.driverLoc = hasLocation(p)
    ? { lat: p.lat, lng: p.lng, heading: p.heading || 0, at: Date.now() }
    : { lat: offer.lat, lng: offer.lng, heading: 0, at: Date.now() };
  for (const o of ride.offers) o.status = o.id === offer.id ? 'accepted' : o.status === 'pending' ? 'closed' : o.status;
  store.save();

  emitRide(ride);
  io.to('drivers').emit('request:removed', { rideId: ride.id, reason: 'taken', driverId: ride.driverId });
  res.json({ ride: rideForCitizen(ride) });
  if (offer.driver.isBot) bots.startTrip(ride, offer).catch((e) => console.warn('[bots]', e.message));
});

app.post('/api/rides/:id/offers/:offerId/decline', auth, only('citizen'), (req, res) => {
  const ride = findRide(req.params.id);
  if (!ride || ride.citizenId !== req.user.id) return fail(res, 404, 'not_found', 'Request not found.');
  const offer = ride.offers.find((o) => o.id === req.params.offerId && o.status === 'pending');
  if (offer) {
    offer.status = 'declined';
    if (offer.driver.isBot) {
      if (BOTS_ENABLED) bots.onOfferDeclined(ride);
    } else {
      io.to('user:' + offer.driverId).emit('request:update', rideForDriver(ride, offer.driverId));
    }
    emitRide(ride);
  }
  res.json({ ride: rideForCitizen(ride) });
});

app.post('/api/rides/:id/rate', auth, only('citizen'), (req, res) => {
  const ride = findRide(req.params.id);
  if (!ride || ride.citizenId !== req.user.id) return fail(res, 404, 'not_found', 'Request not found.');
  if (ride.status !== 'completed' || ride.rated) return res.json({ ok: true });
  const stars = clamp(Math.round(Number(req.body && req.body.stars) || 5), 1, 5);
  ride.rated = stars;
  const driver = findUser(ride.driverId);
  if (driver) {
    driver.ratingSum = (driver.ratingSum || 0) + stars;
    driver.ratingCount = (driver.ratingCount || 0) + 1;
  }
  store.save();
  res.json({ ok: true });
});

// Either side can cancel until the vehicle is loaded.
app.post('/api/rides/:id/cancel', auth, (req, res) => {
  const ride = findRide(req.params.id);
  const u = req.user;
  const isCitizen = ride && ride.citizenId === u.id;
  const isDriver = ride && ride.driverId === u.id;
  if (!ride || (!isCitizen && !isDriver)) return fail(res, 404, 'not_found', 'Request not found.');
  if (!['searching', 'accepted', 'arrived'].includes(ride.status)) {
    return fail(res, 409, 'cannot_cancel', 'This trip can no longer be cancelled.');
  }
  const wasSearching = ride.status === 'searching';
  ride.status = 'cancelled';
  ride.cancelledBy = isCitizen ? 'citizen' : 'driver';
  ride.cancelledAt = Date.now();
  store.save();
  emitRide(ride);
  if (wasSearching) io.to('drivers').emit('request:removed', { rideId: ride.id, reason: 'cancelled' });
  res.json({ ride: isCitizen ? rideForCitizen(ride) : rideForDriver(ride, u.id) });
});

// ---------------------------------------------------------------- driver
app.post('/api/driver/duty', auth, only('driver'), (req, res) => {
  const p = presenceOf(req.user.id);
  const { onDuty, lat, lng } = req.body || {};
  if (!onDuty && activeRideOfDriver(req.user.id)) {
    return fail(res, 409, 'on_trip', 'Finish your current trip before going off duty.');
  }
  if (geo.validPoint({ lat, lng })) {
    p.lat = Number(lat);
    p.lng = Number(lng);
    p.updatedAt = Date.now();
  }
  p.onDuty = !!onDuty;
  res.json({ onDuty: p.onDuty, requests: openRequestsFor(req.user.id) });
});

app.get('/api/driver/requests', auth, only('driver'), (req, res) => {
  res.json({ requests: openRequestsFor(req.user.id) });
});

app.get('/api/driver/summary', auth, only('driver'), (req, res) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const done = db.rides.filter((r) => r.driverId === req.user.id && r.status === 'completed');
  const today = done.filter((r) => (r.completedAt || 0) >= start.getTime());
  res.json({
    todayEarnings: today.reduce((s, r) => s + (r.finalFare || 0), 0),
    todayTrips: today.length,
    totalTrips: done.length,
    rating: ratingOf(req.user),
  });
});

// Driver bids: the citizen's fare, the recommended fare, or their own number.
app.post('/api/rides/:id/offers', auth, only('driver'), (req, res) => {
  const ride = findRide(req.params.id);
  const u = req.user;
  if (!ride || ride.status !== 'searching') return fail(res, 409, 'request_closed', 'This request is no longer open.');
  if (!isAvailable(u.id)) return fail(res, 409, 'off_duty', 'Go on duty to send offers.');
  const fare = round5(Number(req.body && req.body.fare));
  if (!Number.isFinite(fare) || fare < ride.minFare || fare > 20000) {
    return fail(res, 400, 'bad_fare', `Fare must be at least AED ${ride.minFare}.`);
  }
  const p = presence.get(u.id);
  const km = geo.haversineKm(p, ride.pickup) * 1.3;
  for (const o of ride.offers) if (o.driverId === u.id && o.status === 'pending') o.status = 'replaced';
  const pub = publicUser(u);
  ride.offers.push({
    id: crypto.randomUUID(),
    driverId: u.id,
    driver: { id: u.id, name: u.name, phone: u.phone, rating: pub.rating, trips: pub.trips, truck: u.truck, isBot: false },
    fare,
    etaMin: Math.max(1, Math.ceil(km / 0.55)),
    distanceKm: +km.toFixed(1),
    lat: p.lat,
    lng: p.lng,
    createdAt: Date.now(),
    status: 'pending',
  });
  store.save();
  emitRide(ride);
  res.json({ ride: rideForDriver(ride, u.id) });
});

// accepted → arrived → in_trip → completed
app.post('/api/rides/:id/status', auth, only('driver'), (req, res) => {
  const ride = findRide(req.params.id);
  if (!ride || ride.driverId !== req.user.id) return fail(res, 404, 'not_found', 'Trip not found.');
  const next = NEXT_STATUS[ride.status];
  if (!next || (req.body && req.body.status) !== next) {
    return fail(res, 409, 'bad_status', 'That step is not available right now.');
  }
  setStatus(ride, next);
  res.json({ ride: rideForDriver(ride, req.user.id) });
});

app.use((err, req, res, next) => {
  console.error('[error]', err);
  if (res.headersSent) return next(err);
  fail(res, 500, 'server_error', 'Something went wrong on the server.');
});

// ---------------------------------------------------------------- sockets
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  const user = token && findUser(db.sessions[token]);
  if (!user) return next(new Error('unauthorized'));
  socket.data.user = user;
  next();
});

io.on('connection', (socket) => {
  const user = socket.data.user;
  socket.join('user:' + user.id);
  if (user.role !== 'driver') return;

  socket.join('drivers');
  const p = presenceOf(user.id);
  p.sockets.add(socket.id);

  socket.on('driver:location', (loc) => {
    if (!geo.validPoint(loc)) return;
    p.lat = Number(loc.lat);
    p.lng = Number(loc.lng);
    p.heading = Number(loc.heading) || 0;
    p.updatedAt = Date.now();
    const ride = activeRideOfDriver(user.id);
    if (ride) emitLocation(ride, p);
  });

  socket.on('disconnect', () => p.sockets.delete(socket.id));
});

// ---------------------------------------------------------------- start
function listen() {
  server.listen(PORT, '0.0.0.0', () => {
    const ips = Object.values(os.networkInterfaces())
      .flat()
      .filter((n) => n && n.family === 'IPv4' && !n.internal)
      .map((n) => n.address);
    console.log(`\n  Satha (سطحة) backend running`);
    console.log(`  Local:   http://localhost:${PORT}`);
    ips.forEach((ip) => console.log(`  Network: http://${ip}:${PORT}   <- phones on the same Wi-Fi use this`));
    console.log(`  System (demo) drivers: ${BOTS_ENABLED ? 'ON' : 'OFF'}  |  driver radius: ${RADIUS_KM} km`);
    console.log(
      store.kind === 'postgres'
        ? `  Data: Postgres database (DATABASE_URL)\n`
        : `  Data: backend/data/db.json  (a hosted server loses this file on restart; set DATABASE_URL there)\n`
    );
  });
}

// Accounts and trips are loaded before the first request can arrive.
store.init().then(listen, (e) => {
  console.error('[store] could not load the data, not starting:', e.message);
  process.exit(1);
});

// Hosts stop the server with SIGTERM on every deploy and when it goes idle: save first.
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  const hardStop = setTimeout(() => process.exit(0), 8000);
  hardStop.unref();
  store.close().finally(() => process.exit(0));
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
