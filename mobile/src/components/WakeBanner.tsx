import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api';
import { useI18n } from '../i18n';
import { C, F, shadow } from '../theme';

// A free hosted server sleeps when idle. While a request waits for it to wake, say so,
// otherwise the app just looks stuck for a minute.
export default function WakeBanner() {
  const { t, isRTL } = useI18n();
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState(false);
  const waiting = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = api.onWaking((now) => {
      if (now === waiting.current) return;
      waiting.current = now;
      if (timer) clearTimeout(timer);
      timer = null;
      // A server that is already awake answers at once: no need to flash the banner.
      if (now) timer = setTimeout(() => setShow(true), 2500);
      else setShow(false);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!show) return null;
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + 10 }]}>
      <View style={[styles.pill, isRTL && styles.rtl]} accessibilityRole="alert">
        <ActivityIndicator color={C.amber} size="small" />
        <Text style={[styles.text, isRTL && styles.textRtl]}>{t('serverWaking')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 70, right: 70, alignItems: 'center', zIndex: 50 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.ink,
    borderWidth: 1,
    borderColor: C.ink2,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    ...shadow,
  },
  rtl: { flexDirection: 'row-reverse' },
  text: { flexShrink: 1, color: C.white, fontFamily: F.bodyM, fontSize: 13, lineHeight: 19 },
  textRtl: { textAlign: 'right' },
});
