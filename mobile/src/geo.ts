import type { LatLng } from './types';

const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(a: LatLng, b: LatLng) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

// Cuts off the part of a route the truck has already driven, so the line always starts at the truck.
export function trimRoute(coords: [number, number][], from: LatLng): [number, number][] {
  if (!coords || coords.length < 2) return coords || [];
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = (coords[i][0] - from.lat) ** 2 + (coords[i][1] - from.lng) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const rest = coords.slice(Math.min(best + 1, coords.length - 1));
  return [[from.lat, from.lng], ...rest];
}

// Two opposite corners of the area a route covers: enough to keep all of it in view on the map.
export function routeCorners(coords: [number, number][]): LatLng[] {
  if (!coords || !coords.length) return [];
  let s = coords[0][0];
  let w = coords[0][1];
  let n = s;
  let e = w;
  for (const [lat, lng] of coords) {
    s = Math.min(s, lat);
    n = Math.max(n, lat);
    w = Math.min(w, lng);
    e = Math.max(e, lng);
  }
  return [
    { lat: s, lng: w },
    { lat: n, lng: e },
  ];
}

export const fmtKm =(km: number) => (km < 10 ? km.toFixed(1) : String(Math.round(km)));
