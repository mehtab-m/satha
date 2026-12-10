import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R } from '../theme';
import { useI18n } from '../i18n';
import { api } from '../api';
import { useSession } from '../session';
import { Avatar, Btn, Card, IconBtn, LangPill, Plate, Row, Txt } from '../components/ui';
import ServerSettings from './ServerSettings';

type HistoryRide = {
  id: string;
  status: 'completed' | 'cancelled';
  pickup: { name?: string; address?: string };
  dropoff: { name?: string; address?: string };
  finalFare: number | null;
  offeredFare: number;
  distanceKm: number;
  createdAt: number;
};

export default function Profile({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t, money, isRTL, lang } = useI18n();
  const { user, signOut, refreshUser } = useSession();
  const insets = useSafeAreaInsets();
  const [rides, setRides] = useState<HistoryRide[] | null>(null);
  const [serverOpen, setServerOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setRides(null);
    refreshUser();
    api
      .get<{ rides: HistoryRide[] }>('/api/rides/history')
      .then((r) => setRides(r.rides))
      .catch(() => setRides([]));
  }, [visible, refreshUser]);

  if (!user) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.paper }}>
        <ScrollView contentContainerStyle={{ padding: 18, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 30 }}>
          <Row justify="space-between">
            <IconBtn icon="close" label={t('close')} onPress={onClose} />
            <LangPill />
          </Row>

          <Row gap={14} style={{ marginTop: 22 }}>
            <Avatar name={user.name} size={60} />
            <View style={{ flex: 1 }}>
              <Txt v="h2">{user.name}</Txt>
              <Txt v="small" color={C.mute}>
                {/* isolated as left-to-right, so the "+" stays in front of the number in Arabic */}
                {t(user.role)} · {'⁦' + user.phone + '⁩'}
              </Txt>
            </View>
          </Row>

          {user.role === 'driver' ? (
            <Card style={{ marginTop: 16 }}>
              <Row justify="space-between">
                <Plate truck={user.truck} />
                <Row gap={4}>
                  <Ionicons name="star" size={15} color={C.amber} />
                  <Txt v="smallM">{user.rating.toFixed(1)}</Txt>
                  <Txt v="small" color={C.mute}>
                    · {t('trips', { n: user.trips })}
                  </Txt>
                </Row>
              </Row>
            </Card>
          ) : null}

          <Txt v="label" color={C.mute} style={{ marginTop: 26, marginBottom: 8 }}>
            {t('history')}
          </Txt>
          {rides === null ? (
            <ActivityIndicator color={C.ink} style={{ marginVertical: 20 }} />
          ) : rides.length === 0 ? (
            <Card>
              <Txt v="small" color={C.mute}>
                {t('noHistory')}
              </Txt>
            </Card>
          ) : (
            <View style={{ gap: 8 }}>
              {rides.map((r) => (
                <Card key={r.id}>
                  <Row justify="space-between" align="flex-start" gap={10}>
                    <View style={{ flex: 1 }}>
                      <Txt v="bodyM" numberOfLines={1}>
                        {r.dropoff.name || r.dropoff.address || t('pinned')}
                      </Txt>
                      <Txt v="small" color={C.mute} numberOfLines={1}>
                        {new Date(r.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-AE' : 'en-GB', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {' · '}
                        {r.distanceKm} {t('km')}
                      </Txt>
                    </View>
                    <View style={{ alignItems: isRTL ? 'flex-start' : 'flex-end' }}>
                      <Txt v="title">{money(r.finalFare ?? r.offeredFare)}</Txt>
                      <Txt v="small" color={r.status === 'completed' ? C.go : C.stop}>
                        {t(r.status === 'completed' ? 'st_completed' : 'st_cancelled')}
                      </Txt>
                    </View>
                  </Row>
                </Card>
              ))}
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('server')}
            onPress={() => setServerOpen(true)}
            style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}
          >
            <Row gap={8}>
              <Ionicons name="hardware-chip-outline" size={17} color={C.mute} />
              <Txt v="small" color={C.mute} numberOfLines={1} style={{ flex: 1 }}>
                {t('server')} · {api.getBase()}
              </Txt>
            </Row>
          </Pressable>

          <Btn
            kind="danger"
            icon="log-out-outline"
            title={t('signOut')}
            loading={leaving}
            onPress={async () => {
              setLeaving(true);
              await signOut();
            }}
            style={{ marginTop: 8 }}
          />
        </ScrollView>
        <ServerSettings visible={serverOpen} onClose={() => setServerOpen(false)} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  link: { marginTop: 22, paddingVertical: 12, borderRadius: R.md },
});
