import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, R } from '../theme';
import { useI18n } from '../i18n';
import { api, detectServerUrl } from '../api';
import { Btn, Field, Row, Txt } from '../components/ui';

// Where the backend lives. Normally detected automatically; editable for odd networks.
export default function ServerSettings({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [url, setUrl] = useState(api.getBase());
  const [state, setState] = useState<'idle' | 'testing' | 'ok' | 'bad'>('idle');

  useEffect(() => {
    if (visible) {
      setUrl(api.getBase());
      setState('idle');
    }
  }, [visible]);

  const test = async (target = url) => {
    setState('testing');
    setState((await api.ping(target)) ? 'ok' : 'bad');
  };

  const save = async () => {
    await api.setBase(url.trim() === detectServerUrl() ? null : url);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('close')} />
        <View style={styles.box}>
          <Txt v="h2">{t('serverTitle')}</Txt>
          <Txt v="small" color={C.mute} style={{ marginTop: 4, marginBottom: 14 }}>
            {t('serverHint')}
          </Txt>
          <Field
            label="URL"
            value={url}
            onChangeText={(v) => {
              setUrl(v);
              setState('idle');
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="http://192.168.1.10:4000"
            style={{ textAlign: 'left' }}
          />
          {state === 'ok' || state === 'bad' ? (
            <Row gap={6} style={{ marginTop: 10 }}>
              <Ionicons
                name={state === 'ok' ? 'checkmark-circle' : 'close-circle'}
                size={18}
                color={state === 'ok' ? C.go : C.stop}
              />
              <Txt v="smallM" color={state === 'ok' ? C.go : C.stop}>
                {t(state === 'ok' ? 'serverOk' : 'serverBad')}
              </Txt>
            </Row>
          ) : null}
          <Row gap={10} style={{ marginTop: 16 }}>
            <Btn
              kind="quiet"
              small
              title={t('testConnection')}
              loading={state === 'testing'}
              onPress={() => test()}
              style={{ flex: 1 }}
            />
            <Btn
              kind="quiet"
              small
              title={t('autoDetect')}
              onPress={() => {
                const d = detectServerUrl();
                setUrl(d);
                test(d);
              }}
              style={{ flex: 1 }}
            />
          </Row>
          <Row gap={10} style={{ marginTop: 10 }}>
            <Btn kind="outline" title={t('cancel')} onPress={onClose} style={{ flex: 1 }} />
            <Btn title={t('save')} onPress={save} style={{ flex: 1 }} />
          </Row>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(21,24,28,0.55)', justifyContent: 'center', padding: 18 },
  box: {
    backgroundColor: C.paper,
    borderRadius: R.xl,
    padding: 20,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
});
