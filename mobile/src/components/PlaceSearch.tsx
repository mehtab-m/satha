import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, F, R } from '../theme';
import { useI18n } from '../i18n';
import { api, qs } from '../api';
import { Chip, IconBtn, Row, Txt } from './ui';
import type { LatLng, Place } from '../types';

// The surrounding box already shows focus; drop the browser's second ring on web.
const noOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

type Props = {
  visible: boolean;
  near: LatLng | null;
  onPick: (p: Place) => void;
  onChooseOnMap: () => void;
  onClose: () => void;
};

// Drop-off search: garages, workshops, addresses — biased to where the user is.
export default function PlaceSearch({ visible, near, onPick, onChooseOnMap, onClose }: Props) {
  const { t, isRTL, lang } = useI18n();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!visible) {
      setQ('');
      setResults([]);
      setSearched(false);
    }
  }, [visible]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setSearched(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    let dead = false;
    const id = setTimeout(async () => {
      try {
        const r = await api.get<{ results: Place[] }>(
          `/api/geo/search?${qs({ q: term, lat: near?.lat, lng: near?.lng, lang })}`
        );
        if (!dead) setResults(r.results);
      } catch {
        if (!dead) setResults([]);
      } finally {
        if (!dead) {
          setLoading(false);
          setSearched(true);
        }
      }
    }, 450);
    return () => {
      dead = true;
      clearTimeout(id);
    };
  }, [q, near?.lat, near?.lng, lang]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: C.paper, paddingTop: insets.top + 10 }}
      >
        <Row gap={10} style={{ paddingHorizontal: 14 }}>
          <IconBtn icon={isRTL ? 'arrow-forward' : 'arrow-back'} label={t('back')} onPress={onClose} />
          <View style={styles.inputWrap}>
            <TextInput
              autoFocus
              value={q}
              onChangeText={setQ}
              placeholder={t('searchPlace')}
              placeholderTextColor={C.faint}
              accessibilityLabel={t('searchPlace')}
              returnKeyType="search"
              style={[styles.input, { textAlign: isRTL ? 'right' : 'left' }, noOutline]}
            />
            {loading ? <ActivityIndicator color={C.ink} /> : null}
          </View>
        </Row>

        <Row gap={8} wrap style={{ paddingHorizontal: 14, marginTop: 12 }}>
          {(['quickGarage', 'quickWorkshop', 'quickService'] as const).map((k) => (
            <Chip key={k} label={t(k)} icon="construct-outline" onPress={() => setQ(t(k))} />
          ))}
        </Row>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('chooseOnMap')}
          onPress={onChooseOnMap}
          style={({ pressed }) => [styles.mapRow, pressed && { opacity: 0.6 }]}
        >
          <Row gap={12}>
            <View style={styles.mapIcon}>
              <Ionicons name="map-outline" size={19} color={C.ink} />
            </View>
            <Txt v="bodyM" style={{ flex: 1 }}>
              {t('chooseOnMap')}
            </Txt>
            <Ionicons name={isRTL ? 'chevron-back' : 'chevron-forward'} size={18} color={C.mute} />
          </Row>
        </Pressable>

        <FlatList
          data={results}
          keyExtractor={(item, i) => `${item.lat},${item.lng},${i}`}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: insets.bottom + 20 }}
          ListEmptyComponent={
            <Txt v="small" color={C.mute} center style={{ marginTop: 26, paddingHorizontal: 20 }}>
              {loading ? '' : searched ? t('noPlaces') : t('typeToSearch')}
            </Txt>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.name}
              onPress={() => onPick(item)}
              style={({ pressed }) => [styles.result, pressed && { backgroundColor: C.card }]}
            >
              <Row gap={12}>
                <Ionicons name="location-outline" size={20} color={C.mute} />
                <View style={{ flex: 1 }}>
                  <Txt v="bodyM" numberOfLines={1}>
                    {item.name}
                  </Txt>
                  {item.address ? (
                    <Txt v="small" color={C.mute} numberOfLines={1}>
                      {item.address}
                    </Txt>
                  ) : null}
                </View>
                {item.distanceKm != null ? (
                  <Txt v="small" color={C.mute}>
                    {item.distanceKm} {t('km')}
                  </Txt>
                ) : null}
              </Row>
            </Pressable>
          )}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    borderRadius: R.md,
    borderWidth: 1.5,
    borderColor: C.ink,
    backgroundColor: C.card,
    paddingHorizontal: 14,
  },
  input: { flex: 1, fontFamily: F.bodyM, fontSize: 16, color: C.ink, paddingVertical: 10 },
  mapRow: {
    marginHorizontal: 14,
    marginTop: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: C.line,
  },
  mapIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.amberSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  result: { paddingVertical: 13, paddingHorizontal: 4, borderBottomWidth: 1, borderColor: C.line, borderRadius: 8 },
});
