import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  Vibration,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, DUBAI, F, R, shadow } from '../theme';
import { useI18n } from '../i18n';
import { api, qs } from '../api';
import { useSession } from '../session';
import { useLocation } from '../useLocation';
import { fmtKm, haversineKm, routeCorners, trimRoute } from '../geo';
import SathaMap from '../components/SathaMap';
import type { MapFit, MapMarker, MapRoute } from '../components/mapShared';
import PinPicker from '../components/PinPicker';
import { Avatar, Btn, Card, Chip, HazardStrip, IconBtn, Notice, Row, Sheet, Txt } from '../components/ui';
import Profile from './Profile';
import type { DriverRide, LatLng, Place, RideStatus, RouteInfo } from '../types';

const LIVE: RideStatus[] = ['accepted', 'arrived', 'in_trip'];
type Msg = { text: string; tone: 'info' | 'good' | 'bad' };
type Summary = { todayEarnings: number; todayTrips: number; totalTrips: number; rating: number };

export default function DriverHome() {
  const { socket, boot, online, user } = useSession();
  const { t, money, errText, isRTL } = useI18n();
  const { fix, gps, setManual, retry } = useLocation();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();

  const bootRide = (boot?.activeRide as DriverRide | null) ?? null;
  const [onDuty, setOnDuty] = useState<boolean>(!!boot?.onDuty || !!bootRide);
  const [requests, setRequests] = useState<DriverRide[]>([]);
  const [ride, setRide] = useState<DriverRide | null>(bootRide);
  const [doneRide, setDoneRide] = useState<DriverRide | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [offerFor, setOfferFor] = useState<DriverRide | null>(null);
  const [route, setRoute] = useState<RouteInfo | null>(null);

  const [picking, setPicking] = useState(false);
  const [mapCenter, setMapCenter] = useState<LatLng | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notice, setNotice] = useState<Msg | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheetH, setSheetH] = useState(260);
  const [recenter, setRecenter] = useState(0);

  const rideRef = useRef(ride);
  rideRef.current = ride;
  const fixRef = useRef(fix);
  fixRef.current = fix;
  const dutyRef = useRef(onDuty);
  dutyRef.current = onDuty;
  const requestsRef = useRef(requests);
  requestsRef.current = requests;

  const say = useCallback((text: string, tone: Msg['tone'] = 'info') => setNotice({ text, tone }), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  const loadSummary = useCallback(() => {
    api.get<Summary>('/api/driver/summary').then(setSummary).catch(() => {});
  }, []);
  useEffect(loadSummary, [loadSummary]);

  const upsert = useCallback((r: DriverRide, toTop: boolean) => {
    setRequests((list) => {
      const exists = list.some((x) => x.id === r.id);
      if (exists) return list.map((x) => (x.id === r.id ? r : x));
      return toTop ? [r, ...list] : [...list, r];
    });
    setOfferFor((cur) => (cur && cur.id === r.id ? r : cur));
  }, []);

  const drop = useCallback((id: string) => {
    setRequests((list) => list.filter((x) => x.id !== id));
    setOfferFor((cur) => (cur && cur.id === id ? null : cur));
  }, []);

  // ------------------------------------------------------------ duty
  // Tells the server we are on duty and where; also used to re-announce after a reconnect.
  const announce = useCallback(async (duty: boolean) => {
    const f = fixRef.current;
    const res = await api.post<{ onDuty: boolean; requests: DriverRide[] }>('/api/driver/duty', {
      onDuty: duty,
      lat: f?.lat,
      lng: f?.lng,
    });
    setOnDuty(res.onDuty);
    setRequests(res.requests);
    return res;
  }, []);

  const toggleDuty = async () => {
    if (!onDuty && !fix) {
      say(t('needLocation'), 'bad');
      return;
    }
    setBusy('duty');
    try {
      await announce(!onDuty);
    } catch (e) {
      say(errText(e), 'bad');
    } finally {
      setBusy(null);
    }
  };

  // Stream our position while on duty (this is what the citizen's tracking map follows).
  const lastSent = useRef(0);
  useEffect(() => {
    if (!socket || !fix || !onDuty) return;
    const now = Date.now();
    if (now - lastSent.current < 1500) return;
    lastSent.current = now;
    socket.emit('driver:location', { lat: fix.lat, lng: fix.lng, heading: fix.heading });
  }, [socket, fix, onDuty]);

  // First fix after resuming on duty: the server may not know where we are yet.
  const hasFix = !!fix;
  useEffect(() => {
    if (hasFix && dutyRef.current && !rideRef.current) announce(true).catch(() => {});
  }, [hasFix, announce]);

  // ------------------------------------------------------------ live events
  useEffect(() => {
    if (!socket) return;

    const onNew = (r: DriverRide) => {
      if (rideRef.current || !dutyRef.current) return;
      upsert(r, true);
      Vibration.vibrate(350);
    };
    const onReqUpdate = (r: DriverRide) => {
      if (rideRef.current || !dutyRef.current) return;
      const before = requestsRef.current.find((x) => x.id === r.id);
      if (before?.myOffer?.status === 'pending' && r.myOffer?.status === 'declined') say(t('offerDeclined'), 'bad');
      upsert(r, true);
    };
    const onRemoved = (p: { rideId: string; reason: 'taken' | 'cancelled'; driverId?: string }) => {
      const had = requestsRef.current.find((x) => x.id === p.rideId);
      if (had?.myOffer?.status === 'pending') {
        if (p.reason === 'cancelled') say(t('requestCancelled'));
        else if (p.driverId !== user?.id) say(t('takenByOther'));
      }
      drop(p.rideId);
    };
    const onRide = (r: DriverRide) => {
      if (!r.assigned) return;
      if (LIVE.includes(r.status)) {
        if (!rideRef.current) {
          say(t('offerAccepted'), 'good');
          Vibration.vibrate([0, 250, 120, 250]);
        }
        setRide(r);
        setRequests([]);
        setOfferFor(null);
      } else if (r.status === 'cancelled') {
        if (r.cancelledBy === 'citizen') say(t('citizenCancelled'), 'bad');
        setRide(null);
        setRoute(null);
        announce(true).catch(() => {});
      } else if (r.status === 'completed') {
        setRide(null);
        setRoute(null);
        setDoneRide(r);
        loadSummary();
      }
    };
    const onConnect = () => {
      api
        .get<{ activeRide: DriverRide | null }>('/api/me')
        .then((me) => {
          if (me.activeRide) setRide(me.activeRide);
          else {
            if (rideRef.current) setRide(null);
            if (dutyRef.current) announce(true).catch(() => {});
          }
        })
        .catch(() => {});
    };

    socket.on('request:new', onNew);
    socket.on('request:update', onReqUpdate);
    socket.on('request:removed', onRemoved);
    socket.on('ride:update', onRide);
    socket.on('connect', onConnect);
    return () => {
      socket.off('request:new', onNew);
      socket.off('request:update', onReqUpdate);
      socket.off('request:removed', onRemoved);
      socket.off('ride:update', onRide);
      socket.off('connect', onConnect);
    };
  }, [socket, upsert, drop, say, t, announce, loadSummary, user?.id]);

  // Safety net under the sockets: re-read open requests every few seconds.
  const idle = onDuty && !ride && !doneRide;
  useEffect(() => {
    if (!idle) return;
    const id = setInterval(() => {
      api
        .get<{ requests: DriverRide[] }>('/api/driver/requests')
        .then((r) => {
          setRequests(r.requests);
          setOfferFor((cur) => (cur ? r.requests.find((x) => x.id === cur.id) ?? null : cur));
        })
        .catch(() => {});
    }, 6000);
    return () => clearInterval(id);
  }, [idle]);

  // ------------------------------------------------------------ road path to the next stop
  const rideId = ride?.id;
  const status = ride?.status;
  useEffect(() => {
    const r = rideRef.current;
    if (!r || !hasFix || (status !== 'accepted' && status !== 'in_trip')) {
      setRoute(null);
      return;
    }
    const target = status === 'accepted' ? r.pickup : r.dropoff;
    let dead = false;
    const load = () => {
      const from = fixRef.current;
      if (!from) return;
      api
        .get<RouteInfo>(`/api/geo/route?${qs({ flat: from.lat, flng: from.lng, tlat: target.lat, tlng: target.lng })}`)
        .then((x) => !dead && setRoute(x))
        .catch(() => {});
    };
    load();
    const id = setInterval(load, 10000);
    return () => {
      dead = true;
      clearInterval(id);
    };
  }, [rideId, status, hasFix]);

  // ------------------------------------------------------------ actions
  const sendOffer = async (r: DriverRide, fare: number) => {
    setBusy('offer');
    try {
      const res = await api.post<{ ride: DriverRide }>(`/api/rides/${r.id}/offers`, { fare });
      upsert(res.ride, false);
      setOfferFor(null);
    } catch (e) {
      say(errText(e), 'bad');
      if ((e as { code?: string }).code === 'request_closed') drop(r.id);
    } finally {
      setBusy(null);
    }
  };

  const advance = async () => {
    if (!ride) return;
    const next = ride.status === 'accepted' ? 'arrived' : ride.status === 'arrived' ? 'in_trip' : 'completed';
    setBusy('status');
    try {
      const res = await api.post<{ ride: DriverRide }>(`/api/rides/${ride.id}/status`, { status: next });
      if (res.ride.status === 'completed') {
        setRide(null);
        setRoute(null);
        setDoneRide(res.ride);
        loadSummary();
      } else setRide(res.ride);
    } catch (e) {
      say(errText(e), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const cancelRide = async () => {
    if (!ride) return;
    setBusy('cancel');
    try {
      await api.post(`/api/rides/${ride.id}/cancel`);
      setRide(null);
      setRoute(null);
      announce(true).catch(() => {});
    } catch (e) {
      say(errText(e), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const navigateTo = (p: Place) =>
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=driving`).catch(
      () => {}
    );

  // ------------------------------------------------------------ map
  const markers = useMemo<MapMarker[]>(() => {
    const m: MapMarker[] = [];
    if (picking) return m;
    if (fix) {
      m.push(
        onDuty
          ? { id: 'me', kind: 'truck', lat: fix.lat, lng: fix.lng, heading: fix.heading }
          : { id: 'me', kind: 'me', lat: fix.lat, lng: fix.lng }
      );
    }
    const focus = ride ?? offerFor;
    if (focus) {
      if (!ride || ride.status !== 'in_trip') {
        m.push({ id: 'pickup', kind: 'pickup', lat: focus.pickup.lat, lng: focus.pickup.lng, label: t('pickup') });
      }
      m.push({ id: 'dropoff', kind: 'dropoff', lat: focus.dropoff.lat, lng: focus.dropoff.lng, label: t('dropoff') });
    } else {
      requests.forEach((r) => m.push({ id: 'req_' + r.id, kind: 'pickup', lat: r.pickup.lat, lng: r.pickup.lng }));
    }
    return m;
  }, [picking, fix, onDuty, ride, offerFor, requests, t]);

  const routes = useMemo<MapRoute[]>(() => {
    if (picking || !ride || !route || !fix) return [];
    return [{ id: 'leg', coords: trimRoute(route.coords, fix), color: C.ink }];
  }, [picking, ride, route, fix]);

  const fit = useMemo<MapFit | null>(() => {
    const pad = { top: insets.top + 150, bottom: sheetH };
    const bucket = Math.round(sheetH / 60);
    if (picking) return { key: `pick-${recenter}`, points: [fix ?? DUBAI], maxZoom: fix ? 16 : 11 };
    if (ride) {
      const target = ride.status === 'in_trip' ? ride.dropoff : ride.pickup;
      // Re-frame each time the remaining distance halves, so the map closes in on the destination.
      const near = fix ? Math.max(-3, Math.floor(Math.log2(Math.max(haversineKm(fix, target), 0.05)))) : 'x';
      return {
        key: `ride-${ride.id}-${ride.status}-${near}-${route ? 'road' : 'line'}-${bucket}-${recenter}`,
        points: fix ? [fix, target, ...(route ? routeCorners(trimRoute(route.coords, fix)) : [])] : [target],
        maxZoom: 16,
        ...pad,
      };
    }
    if (offerFor) {
      return {
        key: `offer-${offerFor.id}-${bucket}-${recenter}`,
        points: fix ? [fix, offerFor.pickup, offerFor.dropoff] : [offerFor.pickup, offerFor.dropoff],
        ...pad,
      };
    }
    if (fix) {
      return {
        key: `me-${fix.manual ? 'm' : 'g'}-${onDuty ? requests.length : 'off'}-${bucket}-${recenter}`,
        points: [fix, ...(onDuty ? requests.map((r) => r.pickup) : [])],
        maxZoom: 15,
        ...pad,
      };
    }
    return null;
  }, [picking, ride, offerFor, fix, route, onDuty, requests, sheetH, recenter, insets.top]);

  const onSheetLayout = (h: number) => {
    if (Math.abs(h - sheetH) > 8) setSheetH(h);
  };

  // ------------------------------------------------------------ render
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <SathaMap markers={markers} routes={routes} fit={fit} onMove={(c) => setMapCenter(c)} onError={(m) => say(m, 'bad')} />

      {!picking ? (
        <View style={[styles.top, { top: insets.top + 10 }]}>
          <Row justify="space-between">
            <IconBtn icon="person" label={t('account')} onPress={() => setProfileOpen(true)} />
            {!online ? (
              <View style={styles.pill}>
                <ActivityIndicator size="small" color={C.white} />
                <Txt v="smallM" color={C.white}>
                  {t('reconnecting')}
                </Txt>
              </View>
            ) : null}
            <IconBtn icon="locate" label={t('yourLocation')} onPress={() => setRecenter((n) => n + 1)} />
          </Row>

          {/* Duty switch: the one control a driver uses most */}
          {!ride && !doneRide ? (
            <View style={[styles.duty, shadow, onDuty && { backgroundColor: C.ink }]}>
              <HazardStrip active={onDuty} height={7} />
              <Row gap={12} style={{ padding: 12 }}>
                <View style={{ flex: 1 }}>
                  <Txt v="title" color={onDuty ? C.amber : C.ink}>
                    {t(onDuty ? 'onDuty' : 'offDuty')}
                  </Txt>
                  <Txt v="small" color={onDuty ? '#C9D0D6' : C.mute} numberOfLines={2}>
                    {t(onDuty ? 'onDutySub' : 'offDutySub')}
                  </Txt>
                </View>
                <Pressable
                  accessibilityRole="switch"
                  accessibilityLabel={t('onDuty')}
                  accessibilityState={{ checked: onDuty, busy: busy === 'duty' }}
                  disabled={busy === 'duty'}
                  onPress={toggleDuty}
                  style={[styles.switch, { backgroundColor: onDuty ? C.amber : C.line }]}
                >
                  <View style={[styles.knob, onDuty ? { alignSelf: 'flex-end', backgroundColor: C.ink } : null]}>
                    {busy === 'duty' ? (
                      <ActivityIndicator size="small" color={onDuty ? C.amber : C.ink} />
                    ) : (
                      <Ionicons name="power" size={18} color={onDuty ? C.amber : C.mute} />
                    )}
                  </View>
                </Pressable>
              </Row>
            </View>
          ) : null}
        </View>
      ) : null}

      <Notice text={notice?.text ?? null} tone={notice?.tone} onDone={clearNotice} />

      {picking ? (
        <PinPicker
          center={mapCenter}
          confirmLabel={t('confirmPosition')}
          onCancel={() => setPicking(false)}
          onConfirm={(p) => {
            setManual(p);
            setPicking(false);
          }}
        />
      ) : doneRide ? (
        <Sheet>
          <View onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height + 40)}>
            <View style={styles.doneIcon}>
              <Ionicons name="checkmark" size={30} color={C.white} />
            </View>
            <Txt v="h1" center style={{ marginTop: 8 }}>
              {t('earned', { fare: money(doneRide.finalFare) })}
            </Txt>
            <Txt v="small" color={C.mute} center>
              {t('collectCash')}
            </Txt>
            <Btn
              title={t('done')}
              onPress={() => {
                setDoneRide(null);
                announce(true).catch(() => {});
              }}
              style={{ marginTop: 18 }}
            />
          </View>
        </Sheet>
      ) : ride ? (
        <Sheet hazard>
          <View onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height + 40)}>
            <TripPanel
              ride={ride}
              route={route}
              busy={busy}
              onAdvance={advance}
              onCancel={cancelRide}
              onNavigate={() => navigateTo(ride.status === 'in_trip' ? ride.dropoff : ride.pickup)}
            />
          </View>
        </Sheet>
      ) : offerFor ? (
        <Sheet>
          <View onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height + 40)}>
            <OfferPanel
              request={offerFor}
              busy={busy === 'offer'}
              onClose={() => setOfferFor(null)}
              onSend={(fare) => sendOffer(offerFor, fare)}
            />
          </View>
        </Sheet>
      ) : (
        <Sheet>
          <View onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height + 40)}>
            {!fix ? (
              <View style={{ paddingTop: 8, gap: 12 }}>
                {gps === 'off' ? (
                  <Txt v="bodyM">{t('gpsOff')}</Txt>
                ) : (
                  <Row gap={10} justify="center">
                    <ActivityIndicator color={C.ink} />
                    <Txt v="bodyM">{t('locating')}</Txt>
                  </Row>
                )}
                <Row gap={10}>
                  <Btn kind="outline" icon="map-outline" title={t('setOnMap')} onPress={() => setPicking(true)} style={{ flex: 1 }} />
                  {gps === 'off' ? <Btn icon="locate" title={t('gpsAllow')} onPress={retry} style={{ flex: 1 }} /> : null}
                </Row>
              </View>
            ) : (
              <>
                <Row style={{ marginTop: 8 }} gap={8}>
                  <Stat label={t('today')} value={money(summary?.todayEarnings ?? 0)} wide />
                  <Stat label={t('tripsCount')} value={String(summary?.todayTrips ?? 0)} />
                  <Stat label={t('rating')} value={(summary?.rating ?? user?.rating ?? 5).toFixed(1)} />
                </Row>

                {onDuty ? (
                  <>
                    <Row justify="space-between" style={{ marginTop: 16, marginBottom: 8 }}>
                      <Txt v="label" color={C.mute}>
                        {t('nearRequests')}
                      </Txt>
                      {requests.length ? (
                        <View style={styles.count}>
                          <Txt v="smallM" color={C.ink}>
                            {requests.length}
                          </Txt>
                        </View>
                      ) : null}
                    </Row>
                    {requests.length === 0 ? (
                      <Card>
                        <Txt v="small" color={C.mute}>
                          {t('noRequests')}
                        </Txt>
                      </Card>
                    ) : (
                      <ScrollView style={{ maxHeight: Math.round(winH * 0.42) }} showsVerticalScrollIndicator={false}>
                        <View style={{ gap: 10 }}>
                          {requests.map((r) => (
                            <RequestCard key={r.id} request={r} onOffer={() => setOfferFor(r)} />
                          ))}
                        </View>
                      </ScrollView>
                    )}
                  </>
                ) : (
                  <Btn
                    icon="power"
                    title={t('goOnDuty')}
                    loading={busy === 'duty'}
                    onPress={toggleDuty}
                    style={{ marginTop: 14 }}
                  />
                )}
                {fix.manual ? (
                  <Pressable accessibilityRole="button" onPress={() => setPicking(true)} hitSlop={6} style={{ paddingTop: 12 }}>
                    <Txt v="small" color={C.mute} center style={{ textDecorationLine: 'underline' }}>
                      {t('setOnMap')}
                    </Txt>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        </Sheet>
      )}

      <Profile visible={profileOpen} onClose={() => setProfileOpen(false)} />
    </View>
  );
}

// ---------------------------------------------------------------- pieces
function Stat({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <View style={[styles.stat, { flex: wide ? 1.7 : 1 }]}>
      <Txt v="label" color={C.mute} numberOfLines={1}>
        {label}
      </Txt>
      <Txt v="title" numberOfLines={1} style={{ fontSize: 17 }}>
        {value}
      </Txt>
    </View>
  );
}

function Stops({ request }: { request: DriverRide }) {
  const { t } = useI18n();
  const line = (p: Place) => [p.name, p.address].filter(Boolean).join(', ') || t('pinned');
  return (
    <View style={{ gap: 6 }}>
      <Row gap={10}>
        <View style={styles.dotPickup} />
        <Txt v="small" numberOfLines={1} style={{ flex: 1 }}>
          {line(request.pickup)}
        </Txt>
      </Row>
      <Row gap={10}>
        <View style={styles.dotDrop} />
        <Txt v="small" numberOfLines={1} style={{ flex: 1 }}>
          {line(request.dropoff)}
        </Txt>
      </Row>
    </View>
  );
}

function RequestCard({ request, onOffer }: { request: DriverRide; onOffer: () => void }) {
  const { t, money, isRTL } = useI18n();
  const offer = request.myOffer;
  const pending = offer?.status === 'pending';
  const declined = offer?.status === 'declined';
  return (
    <Card>
      <Row justify="space-between" align="flex-start" gap={10}>
        <View style={{ flex: 1 }}>
          <Txt v="title" numberOfLines={1}>
            {request.citizen.name}
          </Txt>
          <Txt v="small" color={C.mute} numberOfLines={1}>
            {t(`v_${request.vehicle.type}` as 'v_sedan')} · {t(`i_${request.vehicle.issue}` as 'i_breakdown')}
          </Txt>
        </View>
        <View style={{ alignItems: isRTL ? 'flex-start' : 'flex-end' }}>
          <Txt v="label" color={C.mute}>
            {t('citizenOffers')}
          </Txt>
          <Txt v="num" style={{ fontSize: 22, lineHeight: 32 }}>
            {money(request.offeredFare)}
          </Txt>
        </View>
      </Row>

      <View style={{ marginTop: 10 }}>
        <Stops request={request} />
      </View>

      <Row justify="space-between" wrap gap={6} style={{ marginTop: 10 }}>
        <Txt v="small" color={C.ink2}>
          {request.toPickupKm != null ? t('toPickup', { km: fmtKm(request.toPickupKm) }) + ' · ' : ''}
          {t('tripDistance', { km: fmtKm(request.distanceKm), min: request.durationMin })}
        </Txt>
        <Txt v="small" color={C.mute}>
          {t('appRecommends')} {money(request.recommendedFare)}
        </Txt>
      </Row>

      {pending ? (
        <View style={styles.sent}>
          <Row justify="space-between" gap={8}>
            <View style={{ flex: 1 }}>
              <Txt v="smallM" color={C.go}>
                {t('offerSent', { fare: money(offer!.fare) })}
              </Txt>
              <Txt v="small" color={C.mute}>
                {t('waitingCitizen')}
              </Txt>
            </View>
            <Btn small kind="quiet" title={t('changeOffer')} onPress={onOffer} />
          </Row>
        </View>
      ) : (
        <>
          {declined ? (
            <Txt v="small" color={C.stop} style={{ marginTop: 10 }}>
              {t('offerDeclined')}
            </Txt>
          ) : null}
          <Btn small title={t('makeOffer')} onPress={onOffer} style={{ marginTop: 10 }} />
        </>
      )}
    </Card>
  );
}

// The driver names a fare: the citizen's, the app's, or their own.
function OfferPanel({
  request,
  busy,
  onClose,
  onSend,
}: {
  request: DriverRide;
  busy: boolean;
  onClose: () => void;
  onSend: (fare: number) => void;
}) {
  const { t, money, isRTL } = useI18n();
  const [fare, setFare] = useState(request.myOffer?.status === 'pending' ? request.myOffer.fare : request.recommendedFare);
  const [text, setText] = useState(String(fare));
  const set = (n: number) => {
    const v = Math.max(request.minFare, Math.round(n / 5) * 5);
    setFare(v);
    setText(String(v));
  };
  const valid = fare >= request.minFare;

  return (
    <View>
      <Row justify="space-between" style={{ marginTop: 6 }}>
        <View style={{ flex: 1 }}>
          <Txt v="h2" numberOfLines={1}>
            {request.citizen.name}
          </Txt>
          <Txt v="small" color={C.mute}>
            {t(`v_${request.vehicle.type}` as 'v_sedan')} · {t(`i_${request.vehicle.issue}` as 'i_breakdown')} ·{' '}
            {t('tripDistance', { km: fmtKm(request.distanceKm), min: request.durationMin })}
          </Txt>
        </View>
        <IconBtn icon="close" label={t('close')} onPress={onClose} />
      </Row>

      <Card style={{ marginTop: 12 }}>
        <Stops request={request} />
      </Card>

      <Row gap={8} style={{ marginTop: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('citizenOffers')} ${money(request.offeredFare)}`}
          onPress={() => set(request.offeredFare)}
          style={[styles.quick, fare === request.offeredFare && styles.quickOn]}
        >
          <Txt v="label" color={C.mute}>
            {t('citizenOffers')}
          </Txt>
          <Txt v="title">{money(request.offeredFare)}</Txt>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('appRecommends')} ${money(request.recommendedFare)}`}
          onPress={() => set(request.recommendedFare)}
          style={[styles.quick, fare === request.recommendedFare && styles.quickOn]}
        >
          <Txt v="label" color={C.mute}>
            {t('appRecommends')}
          </Txt>
          <Txt v="title">{money(request.recommendedFare)}</Txt>
        </Pressable>
      </Row>

      <Txt v="label" color={C.mute} style={{ marginTop: 14 }}>
        {t('yourOffer')}
      </Txt>
      <Row gap={10} style={{ marginTop: 6 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="-5" onPress={() => set(fare - 5)} style={styles.step}>
          <Ionicons name="remove" size={24} color={C.ink} />
        </Pressable>
        <View style={styles.fareBox}>
          <Txt v="smallM" color={C.mute}>
            {isRTL ? 'د.إ' : 'AED'}
          </Txt>
          <TextInput
            value={text}
            onChangeText={(v) => {
              const digits = v.replace(/[^\d]/g, '').slice(0, 5);
              setText(digits);
              setFare(Number(digits) || 0);
            }}
            onBlur={() => set(fare)}
            keyboardType="number-pad"
            accessibilityLabel={t('yourOffer')}
            style={[styles.fareInput, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="+5" onPress={() => set(fare + 5)} style={styles.step}>
          <Ionicons name="add" size={24} color={C.ink} />
        </Pressable>
      </Row>
      <Row gap={8} style={{ marginTop: 10 }}>
        {[10, 20, 50].map((n) => (
          <Chip key={n} label={`+${n}`} onPress={() => set(fare + n)} />
        ))}
      </Row>
      {!valid ? (
        <Txt v="small" color={C.stop} style={{ marginTop: 8 }}>
          {t('fareMin', { fare: money(request.minFare) })}
        </Txt>
      ) : null}

      <Btn
        title={
          fare === request.offeredFare ? t('acceptFor', { fare: money(fare) }) : t('sendOffer', { fare: money(fare) })
        }
        disabled={!valid}
        loading={busy}
        onPress={() => onSend(Math.round(fare / 5) * 5)}
        style={{ marginTop: 14 }}
      />
    </View>
  );
}

function TripPanel({
  ride,
  route,
  busy,
  onAdvance,
  onCancel,
  onNavigate,
}: {
  ride: DriverRide;
  route: RouteInfo | null;
  busy: string | null;
  onAdvance: () => void;
  onCancel: () => void;
  onNavigate: () => void;
}) {
  const { t, money, isRTL } = useI18n();
  const [asking, setAsking] = useState(false);
  const title = ride.status === 'accepted' ? t('headToPickup') : ride.status === 'arrived' ? t('atPickup') : t('toDropoff');
  const action = ride.status === 'accepted' ? t('btnArrived') : ride.status === 'arrived' ? t('btnLoaded') : t('btnComplete');
  const target = ride.status === 'in_trip' ? ride.dropoff : ride.pickup;
  const showEta = ride.status !== 'arrived' && route;

  return (
    <View>
      <Row justify="space-between" align="flex-start" gap={12}>
        <View style={{ flex: 1 }}>
          <Txt v="h2">{title}</Txt>
          <Txt v="small" color={C.mute} numberOfLines={2}>
            {[target.name, target.address].filter(Boolean).join(', ') || t('pinned')}
          </Txt>
        </View>
        {showEta ? (
          <View style={{ alignItems: isRTL ? 'flex-start' : 'flex-end' }}>
            <Txt v="num">
              {Math.max(1, route.durationMin)} {t('min')}
            </Txt>
            <Txt v="small" color={C.mute} style={{ marginTop: -4 }}>
              {t('left', { km: fmtKm(route.distanceKm) })}
            </Txt>
          </View>
        ) : null}
      </Row>

      <Card style={{ marginTop: 12 }}>
        <Row gap={12}>
          <Avatar name={ride.citizen.name} />
          <View style={{ flex: 1 }}>
            <Txt v="title" numberOfLines={1}>
              {ride.citizen.name}
            </Txt>
            <Txt v="small" color={C.mute} numberOfLines={1}>
              {t(`v_${ride.vehicle.type}` as 'v_sedan')} · {t(`i_${ride.vehicle.issue}` as 'i_breakdown')}
            </Txt>
          </View>
          <View style={{ alignItems: isRTL ? 'flex-start' : 'flex-end' }}>
            <Txt v="label" color={C.mute}>
              {t('fare')}
            </Txt>
            <Txt v="title">{money(ride.finalFare)}</Txt>
          </View>
        </Row>
      </Card>

      <Row gap={10} style={{ marginTop: 12 }}>
        {ride.citizen.phone ? (
          <Btn
            kind="outline"
            icon="call"
            title={t('call')}
            onPress={() => Linking.openURL(`tel:${ride.citizen.phone}`).catch(() => {})}
            style={{ flex: 1 }}
          />
        ) : null}
        <Btn kind="outline" icon="navigate" title={t('navigate')} onPress={onNavigate} style={{ flex: 1 }} />
      </Row>

      <Btn kind="dark" title={action} loading={busy === 'status'} onPress={onAdvance} style={{ marginTop: 10 }} />

      {ride.status !== 'in_trip' ? (
        asking ? (
          <Row gap={10} style={{ marginTop: 10 }}>
            <Btn small kind="quiet" title={t('keep')} onPress={() => setAsking(false)} style={{ flex: 1 }} />
            <Btn small kind="danger" title={t('cancelTrip')} loading={busy === 'cancel'} onPress={onCancel} style={{ flex: 1.3 }} />
          </Row>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setAsking(true)} hitSlop={6} style={{ paddingVertical: 12 }}>
            <Txt v="smallM" color={C.stop} center>
              {t('cancelTrip')}
            </Txt>
          </Pressable>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 14, right: 14, gap: 10 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.ink,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
  },
  duty: { backgroundColor: C.card, borderRadius: R.lg, overflow: 'hidden' },
  switch: { width: 76, height: 44, borderRadius: 22, padding: 4, justifyContent: 'center' },
  knob: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  stat: {
    backgroundColor: C.card,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  count: {
    minWidth: 26,
    height: 22,
    borderRadius: 11,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  dotPickup: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.ink },
  dotDrop: { width: 12, height: 12, borderRadius: 3, backgroundColor: C.amber, borderWidth: 2, borderColor: C.ink },
  sent: { marginTop: 10, backgroundColor: C.goSoft, borderRadius: R.md, padding: 10 },
  quick: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: R.md,
    backgroundColor: C.card,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  quickOn: { borderColor: C.ink, backgroundColor: C.amberSoft },
  step: {
    width: 54,
    height: 54,
    borderRadius: R.md,
    borderWidth: 1.5,
    borderColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.card,
  },
  fareBox: {
    flex: 1,
    height: 54,
    borderRadius: R.md,
    borderWidth: 1.5,
    borderColor: C.ink,
    backgroundColor: C.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  fareInput: { fontFamily: F.displayX, fontSize: 24, color: C.ink, minWidth: 80, textAlign: 'center', paddingVertical: 0 },
  doneIcon: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.go,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
});
