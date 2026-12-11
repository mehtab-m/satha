import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  Alexandria_600SemiBold,
  Alexandria_700Bold,
  Alexandria_800ExtraBold,
} from '@expo-google-fonts/alexandria';
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';

import { C } from './src/theme';
import { I18nProvider, loadSavedLang } from './src/i18n';
import { SessionProvider, useSession } from './src/session';
import Welcome from './src/screens/Welcome';
import AuthScreen from './src/screens/AuthScreen';
import CitizenHome from './src/screens/CitizenHome';
import DriverHome from './src/screens/DriverHome';
import WakeBanner from './src/components/WakeBanner';
import type { Lang, Role } from './src/types';

function Splash() {
  return (
    <View style={styles.splash}>
      <Text style={styles.splashWord}>سطحة</Text>
      <ActivityIndicator color={C.amber} style={{ marginTop: 18 }} />
    </View>
  );
}

// Citizen and driver are two different apps behind one sign-in.
function Root() {
  const { ready, user } = useSession();
  const [auth, setAuth] = useState<{ role: Role; mode: 'register' | 'login' } | null>(null);

  useEffect(() => {
    if (user) setAuth(null);
  }, [user]);

  if (!ready) return <Splash />;
  if (user) return user.role === 'driver' ? <DriverHome key={user.id} /> : <CitizenHome key={user.id} />;
  if (auth) return <AuthScreen role={auth.role} mode={auth.mode} onBack={() => setAuth(null)} />;
  return <Welcome onStart={(role, mode) => setAuth({ role, mode })} />;
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Alexandria_600SemiBold,
    Alexandria_700Bold,
    Alexandria_800ExtraBold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
  });
  const [lang, setLang] = useState<Lang | null>(null);

  useEffect(() => {
    loadSavedLang().then(setLang);
  }, []);

  if ((!fontsLoaded && !fontError) || !lang) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={C.amber} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <I18nProvider initial={lang}>
        <SessionProvider>
          {/* On a wide browser window the app keeps a phone-sized frame */}
          <View style={styles.stage}>
            <View style={styles.frame}>
              <Root />
              <WakeBanner />
            </View>
          </View>
        </SessionProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  splashWord: { fontFamily: 'Alexandria_800ExtraBold', fontSize: 56, lineHeight: 84, color: C.amber },
  stage: { flex: 1, backgroundColor: Platform.OS === 'web' ? C.ink : C.paper, alignItems: 'center' },
  frame: { flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? 480 : undefined, overflow: 'hidden' },
});
