import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from '../api/client';
import type { Business, LoginResponse, Role, User } from '../api/types';
import type { Lang } from '../i18n/core';
import { useI18n } from '../i18n/I18nProvider';

interface AuthState {
  user: User | null;
  business: Business | null;
  loading: boolean;
  signIn: (res: LoginResponse) => void;
  signOut: () => void;
  setBusiness: (b: Business) => void;
  /** Switches the interface language; when signed in it is also saved to the user's account. */
  setLanguage: (lang: Lang) => void;
  can: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { lang, setLang } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [loading, setLoading] = useState(!!getToken());

  const signOut = useCallback(() => {
    setToken(null);
    setUser(null);
    setBusiness(null);
  }, []);

  const saveLanguage = useCallback((l: Lang) => {
    api.put<User>('/api/auth/me/language', { language: l }).then(setUser, () => {
      /* the choice still applies on this device; it is saved again on the next switch */
    });
  }, []);

  /** A signed-in user gets the language saved on their account; a user who never picked one keeps this device's. */
  const applyUser = useCallback(
    (u: User) => {
      setUser(u);
      if (u.language) setLang(u.language);
      else saveLanguage(lang);
    },
    [lang, setLang, saveLanguage],
  );

  useEffect(() => {
    setUnauthorizedHandler(signOut);
    if (!getToken()) return;
    api
      .get<{ user: User; business: Business }>('/api/auth/me')
      .then((me) => {
        applyUser(me.user);
        setBusiness(me.business);
      })
      .catch(() => signOut())
      .finally(() => setLoading(false));
    // Runs once on start; applyUser changes with the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signOut]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      business,
      loading,
      signIn: (res) => {
        setToken(res.token);
        applyUser(res.user);
        setBusiness(res.business);
      },
      signOut,
      setBusiness,
      setLanguage: (l) => {
        setLang(l);
        if (user && user.language !== l) saveLanguage(l);
      },
      can: (...roles) => !!user && roles.includes(user.role),
    }),
    [user, business, loading, signOut, applyUser, setLang, saveLanguage],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** The signed-in business; only call inside routes that require sign-in. */
export function useBusiness(): Business {
  const { business } = useAuth();
  if (!business) throw new Error('No business loaded');
  return business;
}
