// Distance maths + free, key-less map services (OSRM for roads, Photon/Nominatim for places).
const USER_AGENT = process.env.GEO_USER_AGENT || 'tow-request-mvp/1.0 (development)';
const OSRM = process.env.OSRM_URL || 'https://router.project-osrm.org';

const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

function haversineKm(a, b) {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function bearing(a, b) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function offsetPoint(p, distKm, bearingDeg) {
  const R = 6371;
  const br = toRad(bearingDeg);
  const lat1 = toRad(p.lat);
  const lng1 = toRad(p.lng);
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(distKm / R) + Math.cos(lat1) * Math.sin(distKm / R) * Math.cos(br)
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(br) * Math.sin(distKm / R) * Math.cos(lat1),
      Math.cos(distKm / R) - Math.sin(lat1) * Math.sin(lat2)
    );
  return { lat: toDeg(lat2), lng: toDeg(lng2) };
}

const validPoint = (p) =>
  p &&
  Number.isFinite(Number(p.lat)) &&
  Number.isFinite(Number(p.lng)) &&
  Math.abs(Number(p.lat)) <= 90 &&
  Math.abs(Number(p.lng)) <= 180;

async function getJson(url, ms = 7000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// ---- Road route (with a straight-line fallback so the app never dead-ends) ----
const routeCache = new Map();

function straightLine(from, to) {
  const km = haversineKm(from, to) * 1.3;
  return {
    distanceKm: +km.toFixed(2),
    durationMin: Math.max(1, Math.round((km / 35) * 60)),
    coords: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    approx: true,
  };
}

async function route(from, to) {
  const key = [from.lat, from.lng, to.lat, to.lng].map((n) => Number(n).toFixed(4)).join(',');
  const hit = routeCache.get(key);
  if (hit && Date.now() - hit.at < 120000) return hit.value;

  let value;
  if (haversineKm(from, to) < 0.03) {
    value = { distanceKm: 0, durationMin: 0, coords: [[from.lat, from.lng], [to.lat, to.lng]], approx: false };
  } else {
    try {
      const url = `${OSRM}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
      const data = await getJson(url);
      const r = data.routes && data.routes[0];
      if (!r) throw new Error('no route');
      value = {
        distanceKm: +(r.distance / 1000).toFixed(2),
        durationMin: Math.max(1, Math.round(r.duration / 60)),
        coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        approx: false,
      };
    } catch (e) {
      value = straightLine(from, to);
    }
  }
  routeCache.set(key, { at: Date.now(), value });
  if (routeCache.size > 300) routeCache.delete(routeCache.keys().next().value);
  return value;
}

// ---- Place search / reverse geocoding ----
const uniq = (arr) => arr.filter((v, i) => v && arr.indexOf(v) === i);

function fromPhoton(f) {
  const p = f.properties || {};
  const [lng, lat] = f.geometry.coordinates;
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const name = p.name || street || p.district || p.city || 'Pinned location';
  const address = uniq([street !== name ? street : '', p.district, p.city, p.state, p.country])
    .filter((x) => x !== name)
    .join(', ');
  return { name, address, lat, lng };
}

function fromNominatim(item) {
  const parts = String(item.display_name || '').split(',').map((s) => s.trim());
  const name = item.name || parts[0] || 'Pinned location';
  const address = parts.filter((x) => x !== name).slice(0, 4).join(', ');
  return { name, address, lat: Number(item.lat), lng: Number(item.lon) };
}

async function photonSearch(q, near) {
  let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=en`;
  if (validPoint(near)) url += `&lat=${near.lat}&lon=${near.lng}`;
  const data = await getJson(url, 6000);
  return (data.features || []).map(fromPhoton);
}

async function nominatimSearch(q, near, lang) {
  let url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&q=${encodeURIComponent(q)}&accept-language=${lang}`;
  if (validPoint(near)) {
    const d = 1.2;
    url += `&viewbox=${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`;
  }
  const data = await getJson(url, 6000);
  return (Array.isArray(data) ? data : []).map(fromNominatim);
}

async function search(q, near, lang = 'en') {
  const order = lang === 'ar' ? [nominatimSearch, photonSearch] : [photonSearch, nominatimSearch];
  for (const fn of order) {
    try {
      const out = await fn(q, near, lang);
      if (out.length) {
        if (validPoint(near)) {
          out.forEach((o) => (o.distanceKm = +haversineKm(near, o).toFixed(1)));
          // Places you could actually tow to come first; far-away namesakes sink to the bottom.
          const local = out.filter((o) => o.distanceKm <= 150);
          return local.concat(out.filter((o) => o.distanceKm > 150));
        }
        return out;
      }
    } catch (e) {
      /* try the next provider */
    }
  }
  return [];
}

async function reverse(p, lang = 'en') {
  try {
    const data = await getJson(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p.lat}&lon=${p.lng}&zoom=18&accept-language=${lang}`,
      6000
    );
    if (data && data.display_name) {
      const r = fromNominatim(data);
      return { name: r.name, address: r.address, lat: Number(p.lat), lng: Number(p.lng) };
    }
  } catch (e) {
    /* fall through */
  }
  try {
    const data = await getJson(`https://photon.komoot.io/reverse?lat=${p.lat}&lon=${p.lng}&lang=en`, 6000);
    if (data.features && data.features[0]) {
      const r = fromPhoton(data.features[0]);
      return { name: r.name, address: r.address, lat: Number(p.lat), lng: Number(p.lng) };
    }
  } catch (e) {
    /* fall through */
  }
  return { name: '', address: '', lat: Number(p.lat), lng: Number(p.lng) };
}

module.exports = { haversineKm, bearing, offsetPoint, validPoint, route, search, reverse };
