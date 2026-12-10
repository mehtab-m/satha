import { useEffect, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { LatLng } from '../types';

export type MapMarker = {
  id: string;
  lat: number;
  lng: number;
  kind: 'me' | 'pickup' | 'dropoff' | 'truck' | 'bot'; // bot = system-generated demo truck
  heading?: number;
  label?: string;
};

export type MapRoute = { id: string; coords: [number, number][]; color?: string; dashed?: boolean };

// Change `key` to move the camera; points are fitted inside the area not covered by UI.
export type MapFit = { key: string; points: LatLng[]; top?: number; bottom?: number; maxZoom?: number };

export type MapProps = {
  markers: MapMarker[];
  routes?: MapRoute[];
  fit?: MapFit | null;
  onPress?: (p: LatLng) => void;
  onMove?: (center: LatLng, byUser: boolean) => void;
  onError?: (message: string) => void;
  style?: StyleProp<ViewStyle>;
};

export type MapEvent =
  | { type: 'ready' }
  | { type: 'press'; lat: number; lng: number }
  | { type: 'move'; lat: number; lng: number; user: boolean }
  | { type: 'error'; message: string };

// Long road geometries are thinned before crossing the bridge; the line looks the same.
export function thin(coords: [number, number][], max = 400): [number, number][] {
  if (!coords || coords.length <= max) return coords || [];
  const step = (coords.length - 1) / (max - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < max; i++) out.push(coords[Math.round(i * step)]);
  return out;
}

// Pushes only what changed to the map page. `ready` counts how often the page has (re)started:
// each time it does, everything is sent again, so a reloaded page never stays empty.
export function useMapSync(props: MapProps, post: (json: string) => void, ready: number) {
  const markers = JSON.stringify(props.markers);
  const routes = JSON.stringify((props.routes ?? []).map((r) => ({ ...r, coords: thin(r.coords) })));
  const fit = props.fit;
  const fitKey = fit?.key;
  const postRef = useRef(post);
  postRef.current = post;

  useEffect(() => {
    if (ready) postRef.current(`{"type":"markers","markers":${markers}}`);
  }, [ready, markers]);

  useEffect(() => {
    if (ready) postRef.current(`{"type":"routes","routes":${routes}}`);
  }, [ready, routes]);

  useEffect(() => {
    if (ready && fit) postRef.current(JSON.stringify({ type: 'fit', ...fit }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);
}

export function dispatchMapEvent(evt: MapEvent, props: MapProps, onReady: () => void) {
  if (!evt || !evt.type) return;
  if (evt.type === 'ready') onReady();
  else if (evt.type === 'press') props.onPress?.({ lat: evt.lat, lng: evt.lng });
  else if (evt.type === 'move') props.onMove?.({ lat: evt.lat, lng: evt.lng }, !!evt.user);
  else if (evt.type === 'error') props.onError?.(evt.message);
}
