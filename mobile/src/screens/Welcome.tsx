import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, F, R } from '../theme';
import { useI18n } from '../i18n';
import { HazardStrip, LangPill, Row, Txt } from '../components/ui';
import ServerSettings from './ServerSettings';
import type { Role } from '../types';

type Props = { onStart: (role: Role, mode: 'register' | 'login') => void };

export default function Welcome({ onStart }: Props) {
  const { t, isRTL } = useI18n();
  const insets = useSafeAreaInsets();
  const [serverOpen, setServerOpen] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      {/* Brand block: the word itself, the way it's painted on the truck door */}
      <View style={[styles.hero, { paddingTop: insets.top + 12 }]}>
        <Row justify="space-between">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('server')}
            onPress={() => setServerOpen(true)}
            hitSlop={10}
            style={({ pressed }) => [styles.serverBtn, pressed && { opacity: 0.6 }]}
          >
            <Ionicons name="hardware-chip-outline" size={15} color={C.faint} />
            <Text style={styles.serverTxt}>{t('server')}</Text>
          </Pressable>
          <LangPill dark />
        </Row>

        <View style={{ marginTop: 34, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
          <Text style={styles.wordAr}>سطحة</Text>
          <Text style={styles.wordEn}>SATHA</Text>
        </View>
        <Txt v="body" color="#C9D0D6" style={{ marginTop: 14, maxWidth: 320 }}>
          {t('tagline')}
        </Txt>
      </View>
      <HazardStrip active height={12} />

      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 24, gap: 12 }}>
        <RoleCard
          icon="car-side"
          title={t('needTruck')}
          sub={t('needTruckSub')}
          onPress={() => onStart('citizen', 'register')}
          primary
        />
        <RoleCard
          icon="tow-truck"
          title={t('driveTruck')}
          sub={t('driveTruckSub')}
          onPress={() => onStart('driver', 'register')}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() => onStart('citizen', 'login')}
          hitSlop={8}
          style={({ pressed }) => [{ paddingVertical: 14 }, pressed && { opacity: 0.6 }]}
        >
          <Txt v="bodyM" center style={{ textDecorationLine: 'underline' }}>
            {t('haveAccount')}
          </Txt>
        </Pressable>
      </ScrollView>

      <ServerSettings visible={serverOpen} onClose={() => setServerOpen(false)} />
    </View>
  );
}

function RoleCard({
  icon,
  title,
  sub,
  onPress,
  primary,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  title: string;
  sub: string;
  onPress: () => void;
  primary?: boolean;
}) {
  const { isRTL } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [
        styles.role,
        { backgroundColor: primary ? C.amber : C.card, borderColor: primary ? C.amber : C.line },
        pressed && { opacity: 0.8, transform: [{ scale: 0.99 }] },
      ]}
    >
      <Row gap={14}>
        <View style={[styles.roleIcon, { backgroundColor: primary ? C.ink : C.paper }]}>
          <MaterialCommunityIcons name={icon} size={27} color={primary ? C.amber : C.ink} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="h2" style={{ fontSize: 18, lineHeight: 28 }}>
            {title}
          </Txt>
          <Txt v="small" color={primary ? C.ink2 : C.mute}>
            {sub}
          </Txt>
        </View>
        <Ionicons name={isRTL ? 'arrow-back' : 'arrow-forward'} size={22} color={C.ink} />
      </Row>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: C.ink, paddingHorizontal: 20, paddingBottom: 30 },
  serverBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38 },
  serverTxt: { fontFamily: F.bodyM, fontSize: 13, color: C.faint },
  wordAr: { fontFamily: F.displayX, fontSize: 76, lineHeight: 112, color: C.amber },
  wordEn: { fontFamily: F.displayX, fontSize: 22, lineHeight: 30, color: C.white, letterSpacing: 9, marginTop: -6 },
  role: { borderRadius: R.lg, borderWidth: 1.5, padding: 16 },
  roleIcon: { width: 50, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
