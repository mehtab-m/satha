import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, F, R, shadow } from '../theme';
import { useI18n } from '../i18n';
import type { DriverCard, Truck } from '../types';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// ------------------------------------------------------------------ text
const variants = {
  h1: { fontFamily: F.displayX, fontSize: 30, lineHeight: 42 },
  h2: { fontFamily: F.display, fontSize: 21, lineHeight: 31 },
  title: { fontFamily: F.displayM, fontSize: 16, lineHeight: 25 },
  body: { fontFamily: F.body, fontSize: 15, lineHeight: 23 },
  bodyM: { fontFamily: F.bodyM, fontSize: 15, lineHeight: 23 },
  small: { fontFamily: F.body, fontSize: 13, lineHeight: 20 },
  smallM: { fontFamily: F.bodyB, fontSize: 13, lineHeight: 20 },
  label: { fontFamily: F.bodyB, fontSize: 11, lineHeight: 17 },
  num: { fontFamily: F.displayX, fontSize: 26, lineHeight: 36 },
} as const;

type TxtProps = {
  v?: keyof typeof variants;
  color?: string;
  center?: boolean;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  children?: React.ReactNode;
};

export function Txt({ v = 'body', color = C.ink, center, style, numberOfLines, children }: TxtProps) {
  const { isRTL } = useI18n();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        variants[v],
        { color, textAlign: center ? 'center' : isRTL ? 'right' : 'left' },
        // Tracking suits Latin caps but breaks Arabic letter joins.
        v === 'label' && !isRTL ? { letterSpacing: 0.9, textTransform: 'uppercase' } : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}

// ------------------------------------------------------------------ layout
type RowProps = {
  gap?: number;
  align?: ViewStyle['alignItems'];
  justify?: ViewStyle['justifyContent'];
  wrap?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

// A row that mirrors itself in Arabic.
export function Row({ gap = 0, align = 'center', justify, wrap, style, children }: RowProps) {
  const { isRTL } = useI18n();
  return (
    <View
      style={[
        {
          flexDirection: isRTL ? 'row-reverse' : 'row',
          alignItems: align,
          justifyContent: justify,
          gap,
          flexWrap: wrap ? 'wrap' : 'nowrap',
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

// ------------------------------------------------------------------ buttons
type BtnProps = {
  title: string;
  onPress?: () => void;
  kind?: 'primary' | 'dark' | 'outline' | 'danger' | 'quiet';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Btn({ title, onPress, kind = 'primary', icon, loading, disabled, small, style }: BtnProps) {
  const { isRTL } = useI18n();
  const off = disabled || loading;
  const bg =
    kind === 'primary' ? C.amber : kind === 'dark' ? C.ink : kind === 'danger' ? C.stopSoft : 'transparent';
  const fg = kind === 'dark' ? C.white : kind === 'danger' ? C.stop : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: bg, flexDirection: isRTL ? 'row-reverse' : 'row' },
        kind === 'outline' && { borderWidth: 1.5, borderColor: C.ink },
        kind === 'quiet' && { borderWidth: 1.5, borderColor: C.line },
        pressed && { opacity: 0.75, transform: [{ scale: 0.985 }] },
        off && { opacity: 0.45 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={small ? 16 : 19} color={fg} /> : null}
          <Text
            numberOfLines={1}
            style={{ fontFamily: F.displayM, fontSize: small ? 13 : 15.5, lineHeight: small ? 20 : 24, color: fg }}
          >
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function IconBtn({
  icon,
  onPress,
  label,
  dark,
  style,
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        styles.iconBtn,
        { backgroundColor: dark ? C.ink : C.card },
        pressed && { opacity: 0.7 },
        style,
      ]}
    >
      <Ionicons name={icon} size={21} color={dark ? C.white : C.ink} />
    </Pressable>
  );
}

export function LangPill({ dark }: { dark?: boolean }) {
  const { t, toggleLang } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('language')}
      onPress={toggleLang}
      hitSlop={8}
      style={({ pressed }) => [
        styles.langPill,
        { backgroundColor: dark ? C.ink : C.card },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Ionicons name="globe-outline" size={15} color={dark ? C.white : C.ink} />
      <Text style={{ fontFamily: F.bodyB, fontSize: 13, lineHeight: 20, color: dark ? C.white : C.ink }}>
        {t('langSwitch')}
      </Text>
    </Pressable>
  );
}

// ------------------------------------------------------------------ inputs
export function Field({ label, style, ...rest }: TextInputProps & { label: string }) {
  const { isRTL } = useI18n();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt v="smallM" color={C.ink2}>
        {label}
      </Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={C.faint}
        {...rest}
        onFocus={(e) => {
          setFocus(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocus(false);
          rest.onBlur?.(e);
        }}
        style={[
          styles.input,
          { textAlign: isRTL ? 'right' : 'left', borderColor: focus ? C.ink : C.line },
          // the border above is the focus indicator; drop the browser's second ring on web
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
          style,
        ]}
      />
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? { backgroundColor: C.ink, borderColor: C.ink } : null,
        pressed && { opacity: 0.7 },
      ]}
    >
      {icon ? <Ionicons name={icon} size={14} color={selected ? C.amber : C.mute} /> : null}
      <Text style={{ fontFamily: F.bodyM, fontSize: 13.5, lineHeight: 20, color: selected ? C.white : C.ink }}>
        {label}
      </Text>
    </Pressable>
  );
}

// ------------------------------------------------------------------ identity bits
// Makes it impossible to confuse a system-generated test driver with a real one.
export function DriverBadge({ isBot }: { isBot: boolean }) {
  const { t } = useI18n();
  return (
    <View
      style={[
        styles.badge,
        isBot
          ? { backgroundColor: C.sysSoft, borderColor: C.sys, borderStyle: 'dashed' }
          : { backgroundColor: C.goSoft, borderColor: C.go },
      ]}
    >
      <Ionicons name={isBot ? 'hardware-chip-outline' : 'shield-checkmark'} size={11} color={isBot ? C.sys : C.go} />
      <Text style={{ fontFamily: F.bodyB, fontSize: 10.5, lineHeight: 15, color: isBot ? C.sys : C.go }}>
        {t(isBot ? 'systemBadge' : 'realBadge')}
      </Text>
    </View>
  );
}

// Drawn like a UAE number plate: code on the left, digits on the right.
export function Plate({ truck }: { truck: Truck | null }) {
  const { t } = useI18n();
  if (!truck) return null;
  return (
    <View style={styles.plateWrap}>
      <View style={styles.plate}>
        <Text style={styles.plateText}>{truck.plate}</Text>
      </View>
      <Text style={{ fontFamily: F.body, fontSize: 12.5, lineHeight: 19, color: C.mute }}>{t(truck.type)}</Text>
    </View>
  );
}

export function driverName(d: DriverCard, lang: 'en' | 'ar') {
  return lang === 'ar' && d.nameAr ? d.nameAr : d.name;
}

export function Avatar({ name, isBot, size = 44 }: { name: string; isBot?: boolean; size?: number }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: isBot ? C.sysSoft : C.amberSoft,
        borderWidth: 1.5,
        borderColor: isBot ? C.sys : C.amberDeep,
        borderStyle: isBot ? 'dashed' : 'solid',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {isBot ? (
        <Ionicons name="hardware-chip-outline" size={size * 0.45} color={C.sys} />
      ) : (
        <Text style={{ fontFamily: F.display, fontSize: size * 0.4, color: C.ink }}>{initial}</Text>
      )}
    </View>
  );
}

export function Stars({ value, onChange, size = 34 }: { value: number; onChange?: (n: number) => void; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          accessibilityRole="button"
          accessibilityLabel={`${n}`}
          disabled={!onChange}
          onPress={() => onChange?.(n)}
          hitSlop={4}
        >
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={size} color={n <= value ? C.amber : C.faint} />
        </Pressable>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ signature: hazard strip
// The amber/black chevron tape of a recovery truck. It only appears (and only moves)
// while something is live: a request being broadcast, a driver on duty.
export function HazardStrip({ active = true, height = 10 }: { active?: boolean; height?: number }) {
  const x = useRef(new Animated.Value(0)).current;
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduce)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!active || reduce) return;
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: -32,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== 'web',
      })
    );
    loop.start();
    return () => {
      loop.stop();
      x.setValue(0);
    };
  }, [active, reduce, x]);

  return (
    <View style={{ height, backgroundColor: active ? C.amber : C.line, overflow: 'hidden' }}>
      <Animated.View style={{ flexDirection: 'row', marginLeft: -40, transform: [{ translateX: x }] }}>
        {Array.from({ length: 48 }).map((_, i) => (
          <View
            key={i}
            style={{
              width: 16,
              height: height + 8,
              marginTop: -4,
              marginRight: 16,
              backgroundColor: active ? C.ink : C.faint,
              transform: [{ skewX: '-32deg' }],
            }}
          />
        ))}
      </Animated.View>
    </View>
  );
}

// ------------------------------------------------------------------ surfaces
export function Sheet({
  children,
  hazard,
  style,
}: {
  children: React.ReactNode;
  hazard?: boolean; // show the live strip on top
  style?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.sheet, shadow, style]}>
      <View style={styles.sheetInner}>
        {hazard ? <HazardStrip /> : <View style={styles.grab} />}
        <View
          style={{ paddingHorizontal: 18, paddingTop: hazard ? 16 : 8, paddingBottom: Math.max(insets.bottom, 10) + 10 }}
        >
          {children}
        </View>
      </View>
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

// A short notice at the top of the screen that clears itself.
export function Notice({
  text,
  tone = 'info',
  onDone,
}: {
  text: string | null;
  tone?: 'info' | 'good' | 'bad';
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!text) return;
    const id = setTimeout(onDone, 4500);
    return () => clearTimeout(id);
  }, [text, onDone]);
  if (!text) return null;
  const bg = tone === 'good' ? C.go : tone === 'bad' ? C.stop : C.ink;
  return (
    <Pressable onPress={onDone} style={[styles.notice, shadow, { top: insets.top + 64, backgroundColor: bg }]}>
      <Txt v="bodyM" color={C.white} center>
        {text}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 54,
    borderRadius: R.md,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSmall: { minHeight: 40, paddingHorizontal: 14, borderRadius: R.sm + 2 },
  iconBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
    shadowOpacity: 0.12,
    elevation: 4,
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 19,
  },
  input: {
    minHeight: 52,
    borderWidth: 1.5,
    borderRadius: R.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: C.card,
    fontFamily: F.bodyM,
    fontSize: 16,
    color: C.ink,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    minHeight: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.card,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  plateWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  plate: {
    borderWidth: 1.5,
    borderColor: C.ink,
    borderRadius: 5,
    backgroundColor: C.white,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  plateText: { fontFamily: F.displayM, fontSize: 12.5, lineHeight: 20, color: C.ink, letterSpacing: 1 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.paper,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
  },
  sheetInner: { borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, overflow: 'hidden' },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.line, marginTop: 10 },
  card: {
    backgroundColor: C.card,
    borderRadius: R.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: C.line,
  },
  notice: {
    position: 'absolute',
    left: 16,
    right: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: R.md,
    zIndex: 50,
  },
});
