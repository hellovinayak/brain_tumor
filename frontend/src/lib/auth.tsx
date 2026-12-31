import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError, session, setUnauthorisedHandler, User } from './api';

/**
 * Who is signed in. The profile is cached so the app opens straight away
 * (and offline); the server is asked in the background whether the sign-in
 * is still valid.
 */
const USER_KEY = 'neuroseg-user';

type Status = 'checking' | 'signed-in' | 'signed-out';

interface AuthState {
  user: User | null;
  status: Status;
  login(email: string, password: string, remember: boolean): Promise<User>;
  signup(body: { name: string; email: string; password: string; role?: string; organisation?: string }, remember: boolean): Promise<User>;
  logout(): Promise<void>;
  setUser(user: User): void;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const readCached = (): User | null => {
  try {
    const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(() => (session.get() ? readCached() : null));
  const [status, setStatus] = useState<Status>(() => (!session.get() ? 'signed-out' : readCached() ? 'signed-in' : 'checking'));

  const store = useCallback((u: User | null) => {
    setUserState(u);
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(USER_KEY);
    if (u) (localStorage.getItem('neuroseg-token') ? localStorage : sessionStorage).setItem(USER_KEY, JSON.stringify(u));
  }, []);

  const signOutLocally = useCallback(() => {
    session.clear();
    store(null);
    setStatus('signed-out');
  }, [store]);

  const refresh = useCallback(async () => {
    if (!session.get()) return;
    try {
      store(await api.me());
      setStatus('signed-in');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) signOutLocally();
      // Offline: keep the cached profile; if there is none, let them in once the server answers
      else setStatus((s) => (s === 'checking' && !readCached() ? 'signed-out' : 'signed-in'));
    }
  }, [store, signOutLocally]);

  useEffect(() => {
    setUnauthorisedHandler(signOutLocally);
    refresh();
  }, [refresh, signOutLocally]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      status,
      async login(email, password, remember) {
        const r = await api.login(email, password);
        session.set(r.token, remember);
        store(r.user);
        setStatus('signed-in');
        return r.user;
      },
      async signup(body, remember) {
        const r = await api.signup(body);
        session.set(r.token, remember);
        store(r.user);
        setStatus('signed-in');
        return r.user;
      },
      async logout() {
        try {
          await api.logout();
        } catch {
          /* signing out locally is enough when offline */
        }
        signOutLocally();
      },
      setUser: store,
      refresh,
    }),
    [user, status, store, signOutLocally, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => w && !/^(dr|mr|mrs|ms|prof)\.?$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';
