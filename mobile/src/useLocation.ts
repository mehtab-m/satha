import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LatLng } from './types';

export type GpsState = 'pending' | 'on' | 'off';
export type Fix = LatLng & { heading: number; manual?: boolean };

// Live device position. If GPS is refused or unavailable the user can place
// themselves on the map (setManual) so the app stays usable — handy for testing
// a "driver 1 km away" from a browser tab too.
const MANUAL_KEY = 'satha.manualFix';
const MANUAL_MAX_AGE = 12 * 60 * 60 * 1000; // a hand-placed position older than this is not trusted any more

export function useLocation() {
  const [fix, setFix] = useState<Fix | null>(null);
  const [gps, setGps] = useState<GpsState>('pending');
  const sub = useRef<Location.LocationSubscription | null>(null);
  const manual = useRef(false);
  const gotGps = useRef(false);

  // Without GPS, bring back the spot the user placed themselves on earlier, so a reload
  // or reopening the app does not make them do it again.
  const restore = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(MANUAL_KEY);
      const p = raw ? JSON.parse(raw) : null;
      if (!p || typeof p.lat !== 'number' || typeof p.lng !== 'number') return;
      if (Date.now() - (p.at || 0) > MANUAL_MAX_AGE || manual.current || gotGps.current) return;
      manual.current = true;
      setFix({ lat: p.lat, lng: p.lng, heading: 0, manual: true });
    } catch {}
  }, []);

  const apply = useCallback((pos: Location.LocationObject) => {
    if (manual.current) return;
    gotGps.current = true;
    const h = pos.coords.heading;
    setFix((prev) => ({
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      heading: h != null && h >= 0 ? h : prev?.heading ?? 0,
    }));
    setGps('on');
  }, []);

  const start = useCallback(async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setGps('off');
        restore();
        return;
      }
      // A quick rough fix first so the map jumps to the user immediately, then precise updates.
      Location.getLastKnownPositionAsync()
        .then((p) => p && apply(p))
        .catch(() => {});
      const first = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      apply(first);
      sub.current?.remove();
      sub.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 3 },
        apply,
        () => {}
      );
    } catch {
      setGps((g) => (g === 'on' ? g : 'off'));
      restore();
    }
  }, [apply, restore]);

  useEffect(() => {
    start();
    return () => {
      sub.current?.remove();
      sub.current = null;
    };
  }, [start]);

  const setManual = useCallback((p: LatLng) => {
    manual.current = true;
    setFix({ lat: p.lat, lng: p.lng, heading: 0, manual: true });
    AsyncStorage.setItem(MANUAL_KEY, JSON.stringify({ lat: p.lat, lng: p.lng, at: Date.now() })).catch(() => {});
  }, []);

  const retry = useCallback(() => {
    manual.current = false;
    AsyncStorage.removeItem(MANUAL_KEY).catch(() => {});
    setGps('pending');
    start();
  }, [start]);

  return { fix, gps, setManual, retry };
}
