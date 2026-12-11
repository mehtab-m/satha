import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Socket } from 'socket.io-client';
import { api, ApiError } from './api';
import type { User } from './types';

const TOKEN_KEY = 'satha.token';

type Boot = { user: User; activeRide: any; onDuty?: boolean };

type Ctx = {
  ready: boolean;
  user: User | null;
  boot: Boot | null; // what the server knew about us when the app opened (active ride, duty)
  socket: Socket | null;
  online: boolean;
  signIn: (token: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const SessionContext = createContext<Ctx>(null as unknown as Ctx);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [boot, setBoot] = useState<Boot | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [online, setOnline] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  const openSocket = useCallback(() => {
    socketRef.current?.close();
    const s = api.connect();
    s.on('connect', () => setOnline(true));
    s.on('disconnect', () => setOnline(false));
    socketRef.current = s;
    setSocket(s);
  }, []);

  const closeSocket = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    setSocket(null);
    setOnline(false);
  }, []);

  useEffect(() => {
    (async () => {
      await api.loadBase();
      api.warm();
      try {
        const saved = await AsyncStorage.getItem(TOKEN_KEY);
        if (saved) {
          api.setToken(saved);
          const me = await api.get<Boot>('/api/me');
          setBoot(me);
          setUser(me.user);
          openSocket();
        }
      } catch (e) {
        // A rejected token is forgotten; a network error keeps it for next launch.
        if (e instanceof ApiError && e.status === 401) {
          await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
        }
        api.setToken(null);
      }
      setReady(true);
    })();
    return () => {
      socketRef.current?.close();
    };
  }, [openSocket]);

  const signIn = useCallback(
    async (token: string, u: User) => {
      api.setToken(token);
      await AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
      setBoot(null);
      setUser(u);
      openSocket();
    },
    [openSocket]
  );

  const signOut = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {}
    closeSocket();
    api.setToken(null);
    await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
    setBoot(null);
    setUser(null);
  }, [closeSocket]);

  const refreshUser = useCallback(async () => {
    try {
      const me = await api.get<Boot>('/api/me');
      setUser(me.user);
    } catch {}
  }, []);

  const value = useMemo(
    () => ({ ready, user, boot, socket, online, signIn, signOut, refreshUser }),
    [ready, user, boot, socket, online, signIn, signOut, refreshUser]
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);
