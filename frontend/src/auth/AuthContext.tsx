import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from '../api/client';
import type { Business, LoginResponse, Role, User } from '../api/types';

interface AuthState {
  user: User | null;
  business: Business | null;
  loading: boolean;
  signIn: (res: LoginResponse) => void;
  signOut: () => void;
  setBusiness: (b: Business) => void;
  can: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [loading, setLoading] = useState(!!getToken());

  const signOut = useCallback(() => {
    setToken(null);
    setUser(null);
    setBusiness(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(signOut);
    if (!getToken()) return;
    api
      .get<{ user: User; business: Business }>('/api/auth/me')
      .then((me) => {
        setUser(me.user);
        setBusiness(me.business);
      })
      .catch(() => signOut())
      .finally(() => setLoading(false));
  }, [signOut]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      business,
      loading,
      signIn: (res) => {
        setToken(res.token);
        setUser(res.user);
        setBusiness(res.business);
      },
      signOut,
      setBusiness,
      can: (...roles) => !!user && roles.includes(user.role),
    }),
    [user, business, loading, signOut],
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
