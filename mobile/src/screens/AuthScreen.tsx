import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R } from '../theme';
import { useI18n } from '../i18n';
import { api } from '../api';
import { useSession } from '../session';
import { Btn, Chip, Field, IconBtn, LangPill, Row, Txt } from '../components/ui';
import type { Role, Truck, User } from '../types';

type Props = { role: Role; mode: 'register' | 'login'; onBack: () => void };

export default function AuthScreen({ role: initialRole, mode: initialMode, onBack }: Props) {
  const { t, isRTL, errText } = useI18n();
  const { signIn } = useSession();
  const insets = useSafeAreaInsets();

  const [role, setRole] = useState<Role>(initialRole);
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [plate, setPlate] = useState('');
  const [truckType, setTruckType] = useState<Truck['type']>('flatbed');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const register = mode === 'register';

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      const body = register
        ? { role, name, phone, password, truck: role === 'driver' ? { plate, type: truckType } : undefined }
        : { role, phone, password };
      const res = await api.post<{ token: string; user: User }>(
        register ? '/api/auth/register' : '/api/auth/login',
        body
      );
      await signIn(res.token, res.user);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: C.paper }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 30 }}
      >
        <Row justify="space-between">
          <IconBtn icon={isRTL ? 'arrow-forward' : 'arrow-back'} label={t('back')} onPress={onBack} />
          <LangPill />
        </Row>

        <Txt v="h1" style={{ marginTop: 26 }}>
          {t(register ? 'createAccount' : 'signIn')}
        </Txt>

        {/* Citizen and driver are separate accounts with separate apps behind them */}
        <Row gap={8} style={styles.segment}>
          {(['citizen', 'driver'] as Role[]).map((r) => (
            <Pressable
              key={r}
              accessibilityRole="button"
              accessibilityLabel={t(r)}
              accessibilityState={{ selected: role === r }}
              onPress={() => setRole(r)}
              style={[styles.segBtn, role === r && { backgroundColor: C.ink }]}
            >
              <Txt v="smallM" center color={role === r ? C.white : C.mute}>
                {t(r)}
              </Txt>
            </Pressable>
          ))}
        </Row>

        <View style={{ gap: 14, marginTop: 20 }}>
          {register ? (
            <Field label={t('fullName')} value={name} onChangeText={setName} autoComplete="name" />
          ) : null}
          <Field
            label={t('mobile')}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            placeholder="+971 5X XXX XXXX"
            style={{ textAlign: 'left' }}
          />
          <Field
            label={t('password')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            onSubmitEditing={submit}
          />
          {register && role === 'driver' ? (
            <>
              <Field
                label={t('plate')}
                value={plate}
                onChangeText={setPlate}
                autoCapitalize="characters"
                placeholder="R 48213"
                style={{ textAlign: 'left' }}
              />
              <View style={{ gap: 6 }}>
                <Txt v="smallM" color={C.ink2}>
                  {t('truckType')}
                </Txt>
                <Row gap={8} wrap>
                  {(['flatbed', 'hydraulic', 'winch'] as Truck['type'][]).map((k) => (
                    <Chip key={k} label={t(k)} selected={truckType === k} onPress={() => setTruckType(k)} />
                  ))}
                </Row>
              </View>
            </>
          ) : null}
        </View>

        {error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Txt v="smallM" color={C.stop}>
              {error}
            </Txt>
          </View>
        ) : null}

        <Btn
          title={t(register ? 'createAccount' : 'signIn')}
          onPress={submit}
          loading={busy}
          style={{ marginTop: 22 }}
        />

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setMode(register ? 'login' : 'register');
            setError(null);
          }}
          hitSlop={8}
          style={({ pressed }) => [{ paddingVertical: 18 }, pressed && { opacity: 0.6 }]}
        >
          <Txt v="bodyM" center style={{ textDecorationLine: 'underline' }}>
            {t(register ? 'haveAccount' : 'noAccount')}
          </Txt>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  segment: { marginTop: 16, backgroundColor: C.card, borderRadius: R.md, padding: 4, borderWidth: 1, borderColor: C.line },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: R.sm },
  error: { marginTop: 16, backgroundColor: C.stopSoft, borderRadius: R.md, padding: 12 },
});
