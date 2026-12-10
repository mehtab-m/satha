import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, shadow } from '../theme';
import { useI18n } from '../i18n';
import { api, qs } from '../api';
import { Btn, Row, Sheet, Txt } from './ui';
import type { LatLng, Place } from '../types';

type Props = {
  center: LatLng | null; // live centre of the map underneath
  confirmLabel: string;
  onConfirm: (place: Place) => void;
  onCancel: () => void;
};

// "Move the map under the pin" picker, drawn over the map.
export default function PinPicker({ center, confirmLabel, onConfirm, onCancel }: Props) {
  const { t, lang } = useI18n();
  const insets = useSafeAreaInsets();
  const [place, setPlace] = useState<Place | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!center) return;
    setLoading(true);
    let dead = false;
    const id = setTimeout(async () => {
      try {
        const r = await api.get<Place>(`/api/geo/reverse?${qs({ lat: center.lat, lng: center.lng, lang })}`);
        if (!dead) setPlace({ ...r, lat: center.lat, lng: center.lng });
      } catch {
        if (!dead) setPlace({ lat: center.lat, lng: center.lng, name: '', address: '' });
      } finally {
        if (!dead) setLoading(false);
      }
    }, 450);
    return () => {
      dead = true;
      clearTimeout(id);
    };
  }, [center?.lat, center?.lng, lang]);

  return (
    <>
      <View pointerEvents="none" style={[styles.hint, shadow, { top: insets.top + 70 }]}>
        <Txt v="smallM" color={C.white} center>
          {t('movePin')}
        </Txt>
      </View>

      {/* The pin's tip sits exactly on the map centre */}
      <View pointerEvents="none" style={styles.pinWrap}>
        <View style={styles.pinHead}>
          <View style={styles.pinDot} />
        </View>
        <View style={styles.pinStem} />
      </View>

      <Sheet>
        <Txt v="title" numberOfLines={1} style={{ marginTop: 6 }}>
          {loading ? '…' : place?.name || t('pinned')}
        </Txt>
        <Txt v="small" color={C.mute} numberOfLines={1}>
          {loading ? ' ' : place?.address || (center ? `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}` : ' ')}
        </Txt>
        <Row gap={10} style={{ marginTop: 14 }}>
          <Btn kind="outline" title={t('cancel')} onPress={onCancel} style={{ flex: 1 }} />
          <Btn
            title={confirmLabel}
            disabled={!center}
            onPress={() => center && onConfirm({ ...(place ?? {}), lat: center.lat, lng: center.lng })}
            style={{ flex: 1.6 }}
          />
        </Row>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  hint: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: C.ink,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  pinWrap: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 34,
    height: 50,
    marginLeft: -17,
    marginTop: -50,
    alignItems: 'center',
  },
  pinHead: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.ink,
    borderWidth: 3,
    borderColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.amber },
  pinStem: { width: 4, height: 16, backgroundColor: C.ink, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
});
