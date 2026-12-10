import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, DUBAI, R } from '../theme';
import { useI18n } from '../i18n';
import { api, qs } from '../api';
import { useSession } from '../session';
import { useLocation } from '../useLocation';
import { fmtKm, haversineKm, routeCorners, trimRoute } from '../geo';
import SathaMap from '../components/SathaMap';
import type { MapFit, MapMarker, MapRoute } from '../components/mapShared';
import PinPicker from '../components/PinPicker';
import PlaceSearch from '../components/PlaceSearch';
import {
  Avatar,
  Btn,
  Card,
  Chip,
  DriverBadge,
  driverName,
  IconBtn,
  Notice,
  Plate,
  Row,
  Sheet,
  Stars,
  Txt,
} from '../components/ui';
import Profile from './Profile';
import type { DriverLoc, Estimate, LatLng, Offer, Place, Ride, RideStatus, RouteInfo } from '../types';

const LIVE: RideStatus[] = ['accepted', 'arrived', 'in_trip'];
const VEHICLES = ['sedan', 'suv', 'pickup', 'van', 'bike'] as const;
const ISSUES = ['breakdown', 'accident', 'flat', 'battery', 'transport'] as const;

type Nearby = { id: string; lat: number; lng: number; heading: number; isBot: boolean };
type Picking = null | 'pickup' | 'dropoff' | 'me';
type Msg = { text: string; tone: 'info' | 'good' | 'bad' };

export default function CitizenHome() {
  const { socket, boot, online } = useSession();
  const { t, lang, money, errText, isRTL } = useI18n();
  const { fix, gps, setManual, retry } = useLocation();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();

  const bootRide = (boot?.activeRide as Ride | null) ?? null;
  const [ride, setRide] = useState<Ride | null>(bootRide);
  const [truck, setTruck] = useState<DriverLoc | null>(bootRide?.driverLoc ?? null);
  const [track, setTrack] = useState<RouteInfo | null>(null);

  const [anchor, setAnchor] = useState<LatLng | null>(null); // GPS position, steadied against jitter
  const [hereAddr, setHereAddr] = useState<{ name?: string; address?: string } | null>(null);
  const [customPickup, setCustomPickup] = useState<Place | null>(null);
  const [dropoff, setDropoff] = useState<Place | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [fare, setFare] = useState(0);
  const [vehicle, setVehicle] = useState<string>('sedan');
  const [issue, setIssue] = useState<string>('breakdown');

  const [picking, setPicking] = useState<Picking>(null);
  const [mapCenter, setMapCenter] = useState<LatLng | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [nearby, setNearby] = useState<Nearby[]>([]);
  const [notice, setNotice] = useState<Msg | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheetH, setSheetH] = useState(280);
  const [recenter, setRecenter] = useState(0);

  const rideRef = useRef(ride);
  rideRef.current = ride;
  const truckRef = useRef(truck);
  truckRef.current = truck;
  const lastRec = useRef(0);

  const say = useCallback((text: string, tone: Msg['tone'] = 'info') => setNotice({ text, tone }), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  // ------------------------------------------------------------ where the vehicle is
  useEffect(() => {
    if (!fix) return;
    setAnchor((a) => (!a || haversineKm(a, fix) > 0.06 ? { lat: fix.lat, lng: fix.lng } : a));
  }, [fix]);

  useEffect(() => {
    if (!anchor) return;
    let dead = false;
    api
      .get<Place>(`/api/geo/reverse?${qs({ lat: anchor.lat, lng: anchor.lng, lang })}`)
      .then((r) => !dead && setHereAddr({ name: r.name, address: r.address }))
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [anchor, lang]);

  const pickup = useMemo<Place | null>(
    () => customPickup ?? (anchor ? { ...anchor, name: hereAddr?.name, address: hereAddr?.address } : null),
    [customPickup, anchor, hereAddr]
  );

  // ------------------------------------------------------------ live updates from the server
  const applyRide = useCallback(
    (r: Ride) => {
      if (r.status === 'cancelled') {
        if (r.cancelledBy === 'driver') say(t('driverCancelled'), 'bad');
        else if (r.cancelledBy === 'system') say(t('systemCancelled'), 'bad');
        setRide(null);
        setTruck(null);
        setTrack(null);
        return;
      }
      setRide(r);
      if (r.driverLoc) setTruck((prev) => prev ?? r.driverLoc);
    },
    [say, t]
  );

  useEffect(() => {
    if (!socket) return;
    const onUpdate = (r: Ride) => {
      const cur = rideRef.current;
      if (cur && cur.id !== r.id) return;
      if (!cur && !(r.status === 'searching' || LIVE.includes(r.status))) return;
      applyRide(r);
    };
    const onLoc = (p: DriverLoc & { rideId: string }) => {
      if (rideRef.current?.id === p.rideId) setTruck({ lat: p.lat, lng: p.lng, heading: p.heading });
    };
    // After a dropped connection, ask the server what is true now.
    const onConnect = () => {
      api
        .get<{ activeRide: Ride | null }>('/api/me')
        .then((me) => {
          const cur = rideRef.current;
          if (me.activeRide) applyRide(me.activeRide);
          else if (cur && cur.status !== 'completed') {
            setRide(null);
            setTruck(null);
            setTrack(null);
            say(t('systemCancelled'), 'bad');
          }
        })
        .catch(() => {});
    };
    socket.on('ride:update', onUpdate);
    socket.on('ride:location', onLoc);
    socket.on('connect', onConnect);
    return () => {
      socket.off('ride:update', onUpdate);
      socket.off('ride:location', onLoc);
      socket.off('connect', onConnect);
    };
  }, [socket, applyRide, say, t]);

  // ------------------------------------------------------------ plan: estimate + trucks around
  const pLat = pickup?.lat;
  const pLng = pickup?.lng;
  const dLat = dropoff?.lat;
  const dLng = dropoff?.lng;
  const hasRide = !!ride;

  useEffect(() => {
    if (pLat == null || pLng == null || dLat == null || dLng == null) {
      setEstimate(null);
      return;
    }
    if (hasRide) return;
    let dead = false;
    setEstimating(true);
    api
      .get<Estimate>(`/api/estimate?${qs({ plat: pLat, plng: pLng, dlat: dLat, dlng: dLng })}`)
      .then((e) => {
        if (dead) return;
        setEstimate(e);
        // Keep a fare the user already tuned unless the recommendation itself moved.
        if (lastRec.current !== e.recommendedFare) setFare(e.recommendedFare);
        lastRec.current = e.recommendedFare;
      })
      .catch((e) => !dead && say(errText(e), 'bad'))
      .finally(() => !dead && setEstimating(false));
    return () => {
      dead = true;
    };
  }, [pLat, pLng, dLat, dLng, hasRide, say, errText]);

  useEffect(() => {
    if (hasRide || !anchor) {
      setNearby([]);
      return;
    }
    let dead = false;
    const load = () =>
      api
        .get<{ drivers: Nearby[] }>(`/api/drivers/nearby?${qs({ lat: anchor.lat, lng: anchor.lng })}`)
        .then((r) => !dead && setNearby(r.drivers))
        .catch(() => {});
    load();
    const id = setInterval(load, 8000);
    return () => {
      dead = true;
      clearInterval(id);
    };
  }, [hasRide, anchor]);

  // ------------------------------------------------------------ tracking: road path + time from the truck
  const rideId = ride?.id;
  const status = ride?.status;
  useEffect(() => {
    const r = rideRef.current;
    if (!r || (status !== 'accepted' && status !== 'in_trip')) {
      setTrack(null);
      return;
    }
    const target = status === 'accepted' ? r.pickup : r.dropoff;
    let dead = false;
    const load = () => {
      const from = truckRef.current;
      if (!from) return;
      api
        .get<RouteInfo>(`/api/geo/route?${qs({ flat: from.lat, flng: from.lng, tlat: target.lat, tlng: target.lng })}`)
        .then((route) => !dead && setTrack(route))
        .catch(() => {});
    };
    load();
    const id = setInterval(load, 7000);
    return () => {
      dead = true;
      clearInterval(id);
    };
  }, [rideId, status, !!truck]);

  // ------------------------------------------------------------ actions
  const request = async () => {
    if (!pickup || !dropoff || !estimate) return;
    setBusy('request');
    try {
      const r = await api.post<{ ride: Ride }>('/api/rides', {
        pickup,
        dropoff,
        vehicle: { type: vehicle, issue },
        offeredFare: fare,
      });
      setTruck(null);
      setTrack(null);
      setRide((cur) => (cur && cur.id === r.ride.id ? cur : r.ride));
    } catch (e) {
      say(errText(e), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const act = async (key: string, path: string, body?: object) => {
    setBusy(key);
    try {
      const r = await api.post<{ ride: Ride }>(path, body);
      if (r.ride) applyRide(r.ride);
    } catch (e) {
      say(errText(e), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const finish = async (stars: number) => {
    if (ride) api.post(`/api/rides/${ride.id}/rate`, { stars }).catch(() => {});
    setRide(null);
    setTruck(null);
    setTrack(null);
    setDropoff(null);
    setEstimate(null);
    setCustomPickup(null);
  };

  const confirmPick = (p: Place) => {
    if (picking === 'me') setManual(p);
    else if (picking === 'pickup') setCustomPickup(p);
    else if (picking === 'dropoff') setDropoff(p);
    setPicking(null);
  };

  // ------------------------------------------------------------ map
  const phase = picking ? 'pick' : !ride ? 'plan' : ride.status === 'searching' ? 'search' : ride.status === 'completed' ? 'done' : 'live';

  const markers = useMemo<MapMarker[]>(() => {
    const m: MapMarker[] = [];
    const me: MapMarker | null = fix ? { id: 'me', kind: 'me', lat: fix.lat, lng: fix.lng } : null;
    if (phase === 'pick') {
      if (me && picking !== 'me') m.push(me);
      return m;
    }
    if (!ride) {
      if (me) m.push(me);
      if (pickup && (customPickup || dropoff)) {
        m.push({ id: 'pickup', kind: 'pickup', lat: pickup.lat, lng: pickup.lng, label: t('pickup') });
      }
      if (dropoff) m.push({ id: 'dropoff', kind: 'dropoff', lat: dropoff.lat, lng: dropoff.lng, label: t('dropoff') });
      nearby.forEach((n) => m.push({ id: n.id, kind: n.isBot ? 'bot' : 'truck', lat: n.lat, lng: n.lng, heading: n.heading }));
      return m;
    }
    m.push({ id: 'pickup', kind: 'pickup', lat: ride.pickup.lat, lng: ride.pickup.lng, label: t('pickup') });
    m.push({ id: 'dropoff', kind: 'dropoff', lat: ride.dropoff.lat, lng: ride.dropoff.lng, label: t('dropoff') });
    if (phase === 'search') {
      ride.offers.forEach((o) =>
        m.push({ id: 'offer_' + o.id, kind: o.driver.isBot ? 'bot' : 'truck', lat: o.lat, lng: o.lng, heading: 0 })
      );
    }
    if (phase === 'live' && truck) {
      m.push({
        id: 'truck',
        kind: ride.driver?.isBot ? 'bot' : 'truck',
        lat: truck.lat,
        lng: truck.lng,
        heading: truck.heading ?? 0,
      });
    }
    return m;
  }, [phase, picking, fix, ride, pickup, customPickup, dropoff, nearby, truck, t]);

  const routes = useMemo<MapRoute[]>(() => {
    if (phase === 'pick') return [];
    if (phase === 'live') {
      return track && truck ? [{ id: 'leg', coords: trimRoute(track.coords, truck), color: C.ink }] : [];
    }
    if (estimate && (phase === 'plan' || phase === 'search')) {
      return [{ id: 'plan', coords: estimate.coords, color: C.ink, dashed: phase === 'search' }];
    }
    return [];
  }, [phase, track, truck, estimate]);

  const fit = useMemo<MapFit | null>(() => {
    const pad = { top: insets.top + 64, bottom: sheetH };
    const bucket = Math.round(sheetH / 60);
    if (phase === 'pick') {
      const p = picking === 'dropoff' ? dropoff ?? pickup ?? fix : picking === 'pickup' ? pickup ?? fix : fix;
      return { key: `pick-${picking}-${recenter}`, points: [p ?? DUBAI], maxZoom: p ? 16 : 11 };
    }
    if (!ride) {
      if (pickup && dropoff) {
        return {
          key: `plan-${pickup.lat.toFixed(4)},${pickup.lng.toFixed(4)}-${dropoff.lat.toFixed(4)},${dropoff.lng.toFixed(4)}-${bucket}-${recenter}`,
          points: [pickup, dropoff],
          ...pad,
        };
      }
      if (pickup) {
        return {
          key: `me-${pickup.lat.toFixed(3)},${pickup.lng.toFixed(3)}-${bucket}-${recenter}`,
          points: [pickup],
          maxZoom: 14.5,
          ...pad,
        };
      }
      return null;
    }
    if (phase === 'search') {
      return {
        key: `search-${ride.id}-${ride.offers.length}-${bucket}-${recenter}`,
        points: [ride.pickup, ...ride.offers.map((o) => ({ lat: o.lat, lng: o.lng }))],
        maxZoom: 15,
        ...pad,
      };
    }
    if (phase === 'live') {
      const target = ride.status === 'in_trip' ? ride.dropoff : ride.pickup;
      // Re-frame each time the remaining distance halves, so the map closes in as the truck does.
      const near = truck ? Math.max(-3, Math.floor(Math.log2(Math.max(haversineKm(truck, target), 0.05)))) : 'x';
      return {
        key: `live-${ride.id}-${ride.status}-${near}-${track ? 'road' : 'line'}-${bucket}-${recenter}`,
        points: truck ? [truck, target, ...(track ? routeCorners(trimRoute(track.coords, truck)) : [])] : [target],
        maxZoom: 16,
        ...pad,
      };
    }
    return { key: `done-${ride.id}-${bucket}`, points: [ride.pickup, ride.dropoff], ...pad };
  }, [phase, picking, ride, pickup, dropoff, fix, truck, track, sheetH, recenter, insets.top]);

  const sheetMax = Math.round(winH * 0.46);
  const onSheetLayout = (h: number) => {
    if (Math.abs(h - sheetH) > 8) setSheetH(h);
  };

  // ------------------------------------------------------------ render
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <SathaMap
        markers={markers}
        routes={routes}
        fit={fit}
        onMove={(c) => setMapCenter(c)}
        onError={(m) => say(m, 'bad')}
      />

      {phase !== 'pick' ? (
        <Row justify="space-between" style={[styles.top, { top: insets.top + 10 }]}>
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
      ) : null}

      <Notice text={notice?.text ?? null} tone={notice?.tone} onDone={clearNotice} />

      {phase === 'pick' ? (
        <PinPicker
          center={mapCenter}
          confirmLabel={t(picking === 'pickup' ? 'confirmPickup' : picking === 'dropoff' ? 'confirmDropoff' : 'confirmPosition')}
          onConfirm={confirmPick}
          onCancel={() => setPicking(null)}
        />
      ) : null}

      {phase === 'plan' ? (
        <Sheet>
          <View onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height + 40)}>
            {!pickup ? (
              <LocateCard
                gps={gps}
                onRetry={retry}
                onSetOnMap={() => setPicking('me')}
              />
            ) : (
              <ScrollView style={{ maxHeight: sheetMax }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {!dropoff ? (
                  <Txt v="h2" style={{ marginTop: 6, marginBottom: 12 }}>
                    {t('whereTo')}
                  </Txt>
                ) : (
                  <View style={{ height: 10 }} />
                )}

                <Card style={{ padding: 0 }}>
                  <PlaceRow
                    kind="pickup"
                    label={t('pickup')}
                    title={customPickup ? customPickup.name || t('pinned') : t('yourLocation')}
                    sub={pickup.name && !customPickup ? [pickup.name, pickup.address].filter(Boolean).join(', ') : pickup.address}
                    onPress={() => setPicking('pickup')}
                    action={customPickup ? { icon: 'locate', label: t('yourLocation'), onPress: () => setCustomPickup(null) } : undefined}
                  />
                  <View style={{ height: 1, backgroundColor: C.line, marginHorizontal: 14 }} />
                  <PlaceRow
                    kind="dropoff"
                    label={t('dropoff')}
                    title={dropoff ? dropoff.name || t('pinned') : t('searchPlace')}
                    sub={dropoff?.address}
                    muted={!dropoff}
                    onPress={() => setSearchOpen(true)}
                  />
                </Card>

                {dropoff ? (
                  <>
                    <Row justify="space-between" style={{ marginTop: 14 }}>
                      <Txt v="label" color={C.mute}>
                        {t('vehicle')}
                      </Txt>
                      {estimate ? (
                        <Txt v="smallM" color={C.ink2}>
                          {fmtKm(estimate.distanceKm)} {t('km')} · {estimate.durationMin} {t('min')}
                        </Txt>
                      ) : null}
                    </Row>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                      <Row gap={8}>
                        {VEHICLES.map((v) => (
                          <Chip key={v} label={t(`v_${v}`)} selected={vehicle === v} onPress={() => setVehicle(v)} />
                        ))}
                      </Row>
                    </ScrollView>
                    <Txt v="label" color={C.mute} style={{ marginTop: 14 }}>
                      {t('issue')}
                    </Txt>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                      <Row gap={8}>
                        {ISSUES.map((v) => (
                          <Chip key={v} label={t(`i_${v}`)} selected={issue === v} onPress={() => setIssue(v)} />
                        ))}
                      </Row>
                    </ScrollView>

                    {estimate ? (
                      <Card style={{ marginTop: 14, paddingVertical: 10 }}>
                        <Row justify="space-between">
                          <Txt v="label" color={C.mute}>
                            {t('yourFare')}
                          </Txt>
                          <Pressable
                            accessibilityRole="button"
                            hitSlop={8}
                            onPress={() => setFare(estimate.recommendedFare)}
                          >
                            <Txt v="smallM" color={fare === estimate.recommendedFare ? C.go : C.ink2}>
                              {t('recommended')} {money(estimate.recommendedFare)}
                            </Txt>
                          </Pressable>
                        </Row>
                        <Row justify="space-between" style={{ marginTop: 6 }}>
                          <StepBtn
                            icon="remove"
                            label="-5"
                            disabled={fare <= estimate.minFare}
                            onPress={() => setFare((f) => Math.max(estimate.minFare, f - 5))}
                          />
                          <Txt v="num" center style={{ fontSize: 28, lineHeight: 40 }}>
                            {money(fare)}
                          </Txt>
                          <StepBtn icon="add" label="+5" onPress={() => setFare((f) => f + 5)} />
                        </Row>
                        <Txt v="small" color={C.mute} center style={{ marginTop: 6 }}>
                          {fare <= estimate.minFare ? t('fareMin', { fare: money(estimate.minFare) }) : t('fareHint')}
                        </Txt>
                      </Card>
                    ) : (
                      <Row gap={10} justify="center" style={{ marginTop: 18 }}>
                        {estimating ? <ActivityIndicator color={C.ink} /> : null}
                        <Txt v="small" color={C.mute}>
                          {t('calculating')}
                        </Txt>
                      </Row>
                    )}

                  </>
                ) : null}
              </ScrollView>
            )}
            {/* The request button stays in view while the details above scroll */}
            {pickup && dropoff ? (
              <Btn
                title={estimate ? `${t('requestTruck')} · ${money(fare)}` : t('requestTruck')}
                disabled={!estimate}
                loading={busy === 'request'}
                onPress={request}
                style={{ marginTop: 12 }}
              />
            ) : null}
          </View>
        </Sheet>
      ) : null}

      {phase === 'search' && ride ? (
        <Sheet hazard>
          <View onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height + 40)}>
            <Txt v="h2">{t('searchingTitle')}</Txt>
            <Txt v="small" color={C.mute}>
              {ride.offers.length ? t('searchingSub') : t('waitingOffers')}
            </Txt>

            <Row justify="space-between" style={{ marginTop: 12 }}>
              <View>
                <Txt v="label" color={C.mute}>
                  {t('yourFare')}
                </Txt>
                <Txt v="h2">{money(ride.offeredFare)}</Txt>
              </View>
              <Row gap={8}>
                <Btn
                  small
                  kind="outline"
                  icon="trending-up"
                  title={`${t('raiseFare')} +10`}
                  loading={busy === 'fare'}
                  onPress={() => act('fare', `/api/rides/${ride.id}/fare`, { offeredFare: ride.offeredFare + 10 })}
                />
              </Row>
            </Row>

            <ScrollView
              style={{ maxHeight: Math.round(winH * 0.4), marginTop: 12 }}
              showsVerticalScrollIndicator={false}
            >
              <View style={{ gap: 10 }}>
                {sortOffers(ride.offers).map((o) => (
                  <OfferCard
                    key={o.id}
                    offer={o}
                    yourFare={ride.offeredFare}
                    busy={busy}
                    onAccept={() => act('acc_' + o.id, `/api/rides/${ride.id}/offers/${o.id}/accept`)}
                    onDecline={() => act('dec_' + o.id, `/api/rides/${ride.id}/offers/${o.id}/decline`)}
                  />
                ))}
              </View>
            </ScrollView>

            <ConfirmCancel
              label={t('cancelRequest')}
              loading={busy === 'cancel'}
              onConfirm={() => act('cancel', `/api/rides/${ride.id}/cancel`)}
            />
          </View>
        </Sheet>
      ) : null}

      {phase === 'live' && ride ? (
        <Sheet hazard={ride.status !== 'arrived'}>
          <View onLayout={(e) => onSheetLayout(e.nativeEvent.layout.height + 40)}>
            <LiveHeader ride={ride} track={track} />
            <Steps status={ride.status} />
            {ride.driver ? (
              <Card style={{ marginTop: 14 }}>
                <Row gap={12}>
                  <Avatar name={ride.driver.name} isBot={ride.driver.isBot} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Txt v="title" numberOfLines={1}>
                      {driverName(ride.driver, lang)}
                    </Txt>
                    <Row gap={8} wrap>
                      <DriverBadge isBot={ride.driver.isBot} />
                      <Row gap={3}>
                        <Ionicons name="star" size={13} color={C.amber} />
                        <Txt v="small">{ride.driver.rating.toFixed(1)}</Txt>
                      </Row>
                    </Row>
                  </View>
                  {ride.driver.phone ? (
                    <IconBtn
                      dark
                      icon="call"
                      label={t('call')}
                      onPress={() => Linking.openURL(`tel:${ride.driver?.phone}`).catch(() => {})}
                    />
                  ) : null}
                </Row>
                <Row justify="space-between" style={{ marginTop: 12 }}>
                  <Plate truck={ride.driver.truck} />
                  <View style={{ alignItems: isRTL ? 'flex-start' : 'flex-end' }}>
                    <Txt v="title">{money(ride.finalFare)}</Txt>
                  </View>
                </Row>
              </Card>
            ) : null}
            <Txt v="small" color={C.mute} center style={{ marginTop: 10 }}>
              {t('payCash')}
            </Txt>
            {ride.status !== 'in_trip' ? (
              <ConfirmCancel
                label={t('cancelTrip')}
                loading={busy === 'cancel'}
                onConfirm={() => act('cancel', `/api/rides/${ride.id}/cancel`)}
              />
            ) : null}
          </View>
        </Sheet>
      ) : null}

      {phase === 'done' && ride ? <DoneSheet ride={ride} onDone={finish} onLayout={onSheetLayout} /> : null}

      <PlaceSearch
        visible={searchOpen}
        near={pickup}
        onClose={() => setSearchOpen(false)}
        onPick={(p) => {
          setDropoff(p);
          setSearchOpen(false);
        }}
        onChooseOnMap={() => {
          setSearchOpen(false);
          setPicking('dropoff');
        }}
      />
      <Profile visible={profileOpen} onClose={() => setProfileOpen(false)} />
    </View>
  );
}

// Real drivers first, then by arrival.
function sortOffers(offers: Offer[]) {
  return [...offers].sort((a, b) => Number(a.driver.isBot) - Number(b.driver.isBot) || a.createdAt - b.createdAt);
}

// ---------------------------------------------------------------- pieces
function LocateCard({ gps, onRetry, onSetOnMap }: { gps: 'pending' | 'on' | 'off'; onRetry: () => void; onSetOnMap: () => void }) {
  const { t } = useI18n();
  if (gps !== 'off') {
    return (
      <View style={{ paddingVertical: 14, gap: 12 }}>
        <Row gap={10} justify="center">
          <ActivityIndicator color={C.ink} />
          <Txt v="bodyM">{t('locating')}</Txt>
        </Row>
        <Btn kind="quiet" small icon="map-outline" title={t('setOnMap')} onPress={onSetOnMap} />
      </View>
    );
  }
  return (
    <View style={{ paddingTop: 8, gap: 12 }}>
      <Row gap={10} align="flex-start">
        <Ionicons name="navigate-circle-outline" size={26} color={C.stop} />
        <Txt v="bodyM" style={{ flex: 1 }}>
          {t('gpsOff')}
        </Txt>
      </Row>
      <Row gap={10}>
        <Btn kind="outline" icon="map-outline" title={t('setOnMap')} onPress={onSetOnMap} style={{ flex: 1 }} />
        <Btn icon="locate" title={t('gpsAllow')} onPress={onRetry} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

function PlaceRow({
  kind,
  label,
  title,
  sub,
  muted,
  onPress,
  action,
}: {
  kind: 'pickup' | 'dropoff';
  label: string;
  title: string;
  sub?: string;
  muted?: boolean;
  onPress: () => void;
  action?: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void };
}) {
  const { isRTL } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${title}`}
      onPress={onPress}
      style={({ pressed }) => [{ paddingHorizontal: 14, paddingVertical: 12 }, pressed && { opacity: 0.6 }]}
    >
      <Row gap={12}>
        <View style={kind === 'pickup' ? styles.dotPickup : styles.dotDrop}>
          <View style={kind === 'pickup' ? styles.dotPickupIn : styles.dotDropIn} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="label" color={C.mute}>
            {label}
          </Txt>
          <Txt v="bodyM" color={muted ? C.faint : C.ink} numberOfLines={1}>
            {title}
          </Txt>
          {sub ? (
            <Txt v="small" color={C.mute} numberOfLines={1}>
              {sub}
            </Txt>
          ) : null}
        </View>
        {action ? (
          <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={10}>
            <Ionicons name={action.icon} size={20} color={C.ink} />
          </Pressable>
        ) : (
          <Ionicons name={isRTL ? 'chevron-back' : 'chevron-forward'} size={18} color={C.faint} />
        )}
      </Row>
    </Pressable>
  );
}

function StepBtn({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: 'add' | 'remove';
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, pressed && { backgroundColor: C.amberSoft }, disabled && { opacity: 0.35 }]}
    >
      <Ionicons name={icon} size={24} color={C.ink} />
    </Pressable>
  );
}

function OfferCard({
  offer,
  yourFare,
  busy,
  onAccept,
  onDecline,
}: {
  offer: Offer;
  yourFare: number;
  busy: string | null;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const { t, money, lang, isRTL } = useI18n();
  const d = offer.driver;
  const diff = offer.fare - yourFare;
  return (
    <Card style={d.isBot ? { borderStyle: 'dashed', borderColor: C.sys } : { borderColor: C.go, borderWidth: 1.5 }}>
      <Row gap={12} align="flex-start">
        <Avatar name={d.name} isBot={d.isBot} />
        <View style={{ flex: 1, gap: 4 }}>
          <Txt v="title" numberOfLines={2}>
            {driverName(d, lang)}
          </Txt>
          <Row>
            <DriverBadge isBot={d.isBot} />
          </Row>
          <Row gap={4}>
            <Ionicons name="star" size={13} color={C.amber} />
            <Txt v="small" color={C.ink2}>
              {d.rating.toFixed(1)} · {t('trips', { n: d.trips })}
            </Txt>
          </Row>
        </View>
        <View style={{ alignItems: isRTL ? 'flex-start' : 'flex-end' }}>
          <Txt v="num">{money(offer.fare)}</Txt>
        </View>
      </Row>

      <Txt v="small" color={diff > 0 ? C.amberDeep : C.go} style={{ marginTop: 8 }}>
        {diff === 0
          ? t('matchesFare')
          : diff > 0
          ? t('aboveFare', { fare: money(diff) })
          : t('belowFare', { fare: money(-diff) })}
      </Txt>

      <Row justify="space-between" wrap gap={6} style={{ marginTop: 8 }}>
        <Plate truck={d.truck} />
        <Row gap={5}>
          <Ionicons name="time-outline" size={14} color={C.mute} />
          <Txt v="small" color={C.mute}>
            {t('away', { min: offer.etaMin, km: fmtKm(offer.distanceKm) })}
          </Txt>
        </Row>
      </Row>

      {d.isBot ? (
        <Txt v="small" color={C.sys} style={{ marginTop: 8 }}>
          {t('systemNote')}
        </Txt>
      ) : null}

      <Row gap={10} style={{ marginTop: 12 }}>
        <Btn
          small
          kind="quiet"
          title={t('decline')}
          loading={busy === 'dec_' + offer.id}
          disabled={!!busy}
          onPress={onDecline}
          style={{ flex: 1 }}
        />
        <Btn
          small
          title={t('accept')}
          loading={busy === 'acc_' + offer.id}
          disabled={!!busy}
          onPress={onAccept}
          style={{ flex: 1.5 }}
        />
      </Row>
    </Card>
  );
}

function LiveHeader({ ride, track }: { ride: Ride; track: RouteInfo | null }) {
  const { t, isRTL } = useI18n();
  const title = ride.status === 'accepted' ? t('onTheWay') : ride.status === 'arrived' ? t('arrivedTitle') : t('inTripTitle');
  const showEta = ride.status !== 'arrived' && track;
  return (
    <Row justify="space-between" align="flex-start" gap={12}>
      <View style={{ flex: 1 }}>
        <Txt v="h2">{title}</Txt>
        <Txt v="small" color={C.mute}>
          {ride.status === 'arrived'
            ? t('arrivedSub')
            : showEta
            ? `${t(ride.status === 'accepted' ? 'arrivesIn' : 'reachesIn')} · ${t('left', { km: fmtKm(track.distanceKm) })}`
            : t('calculating')}
        </Txt>
      </View>
      {showEta ? (
        <View style={[styles.eta, { alignItems: isRTL ? 'flex-start' : 'flex-end' }]}>
          <Txt v="num" style={{ fontSize: 34, lineHeight: 44 }}>
            {Math.max(1, track.durationMin)}
          </Txt>
          <Txt v="smallM" color={C.mute} style={{ marginTop: -6 }}>
            {t('min')}
          </Txt>
        </View>
      ) : null}
    </Row>
  );
}

// The four real stages of a tow, in order.
function Steps({ status }: { status: RideStatus }) {
  const { t } = useI18n();
  const idx = status === 'accepted' ? 0 : status === 'arrived' ? 1 : status === 'in_trip' ? 2 : 3;
  const labels = [t('stepWay'), t('stepArrived'), t('stepLoaded'), t('stepDelivered')];
  return (
    <Row style={{ marginTop: 14 }} align="flex-start">
      {labels.map((label, i) => (
        <View key={label} style={{ flex: 1, alignItems: 'center' }}>
          <Row style={{ alignSelf: 'stretch' }}>
            <View style={[styles.stepLine, { backgroundColor: i === 0 ? 'transparent' : i <= idx ? C.ink : C.line }]} />
            <View
              style={[
                styles.stepDot,
                i < idx && { backgroundColor: C.ink, borderColor: C.ink },
                i === idx && { backgroundColor: C.amber, borderColor: C.ink },
              ]}
            >
              {i < idx ? <Ionicons name="checkmark" size={11} color={C.white} /> : null}
            </View>
            <View
              style={[
                styles.stepLine,
                { backgroundColor: i === labels.length - 1 ? 'transparent' : i < idx ? C.ink : C.line },
              ]}
            />
          </Row>
          <Txt v="small" center color={i <= idx ? C.ink : C.faint} style={{ marginTop: 4, fontSize: 11.5 }}>
            {label}
          </Txt>
        </View>
      ))}
    </Row>
  );
}

// Cancel asks once more, inline, before it does anything.
function ConfirmCancel({ label, onConfirm, loading }: { label: string; onConfirm: () => void; loading?: boolean }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => setAsking(true)}
        hitSlop={6}
        style={({ pressed }) => [{ paddingVertical: 12, marginTop: 4 }, pressed && { opacity: 0.6 }]}
      >
        <Txt v="smallM" color={C.stop} center>
          {label}
        </Txt>
      </Pressable>
    );
  }
  return (
    <Row gap={10} style={{ marginTop: 10 }}>
      <Btn small kind="quiet" title={t('keep')} onPress={() => setAsking(false)} style={{ flex: 1 }} />
      <Btn small kind="danger" title={label} loading={loading} onPress={onConfirm} style={{ flex: 1.3 }} />
    </Row>
  );
}

function DoneSheet({ ride, onDone, onLayout }: { ride: Ride; onDone: (stars: number) => void; onLayout: (h: number) => void }) {
  const { t, money, lang } = useI18n();
  const [stars, setStars] = useState(5);
  return (
    <Sheet>
      <View onLayout={(e) => onLayout(e.nativeEvent.layout.height + 40)} style={{ alignItems: 'stretch' }}>
        <View style={styles.doneIcon}>
          <Ionicons name="checkmark" size={30} color={C.white} />
        </View>
        <Txt v="h2" center style={{ marginTop: 10 }}>
          {t('deliveredTitle')}
        </Txt>
        <Txt v="small" color={C.mute} center numberOfLines={1}>
          {ride.dropoff.name || ride.dropoff.address || ''}
        </Txt>
        <Card style={{ marginTop: 14 }}>
          <Row justify="space-between">
            <Txt v="bodyM">{t('fare')}</Txt>
            <Txt v="num">{money(ride.finalFare)}</Txt>
          </Row>
          <Txt v="small" color={C.mute}>
            {t('payCash')}
          </Txt>
        </Card>
        {ride.driver ? (
          <View style={{ marginTop: 16, gap: 8 }}>
            <Txt v="bodyM" center>
              {t('rateDriver')} · {driverName(ride.driver, lang)}
            </Txt>
            <Stars value={stars} onChange={setStars} />
          </View>
        ) : null}
        <Btn title={t('done')} onPress={() => onDone(stars)} style={{ marginTop: 18 }} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 14, right: 14 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.ink,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
  },
  dotPickup: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotPickupIn: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.amber },
  dotDrop: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: C.amber,
    borderWidth: 2,
    borderColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDropIn: { width: 7, height: 7, borderRadius: 2, backgroundColor: C.ink },
  step: {
    width: 46,
    height: 46,
    borderRadius: R.md,
    borderWidth: 1.5,
    borderColor: C.ink,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.card,
  },
  eta: { minWidth: 64 },
  stepLine: { flex: 1, height: 3, borderRadius: 2 },
  stepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: C.line,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
