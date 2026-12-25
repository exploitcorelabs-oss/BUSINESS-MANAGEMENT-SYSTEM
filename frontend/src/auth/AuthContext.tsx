import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setRequestBranch, setToken, setUnauthorizedHandler } from '../api/client';
import type { Branch, Business, LoginResponse, ModuleKey, Permission, User } from '../api/types';
import type { Lang } from '../i18n/core';
import { useI18n } from '../i18n/I18nProvider';

interface AuthState {
  user: User | null;
  business: Business | null;
  loading: boolean;
  signIn: (res: LoginResponse, remember?: boolean) => void;
  signOut: () => void;
  setBusiness: (b: Business) => void;
  setUser: (u: User) => void;
  /** Switches the interface language; when signed in it is also saved to the user's account. */
  setLanguage: (lang: Lang) => void;
  /** Whether the user may do something. The server checks the same permission on every request. */
  has: (...permissions: Permission[]) => boolean;
  /** Whether the business uses a module. */
  uses: (module: ModuleKey) => boolean;
  /** Active branches this user can work in. */
  branches: Branch[];
  /** null shows every branch together. */
  branchId: number | null;
  setBranch: (id: number | null) => void;
  reloadBranches: () => void;
}

const AuthContext = createContext<AuthState | null>(null);
const BRANCH_KEY = 'bms.branch';

export function AuthProvider({ children }: { children: ReactNode }) {
  const { lang, setLang } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<number | null>(null);
  const [loading, setLoading] = useState(!!getToken());

  const setBranch = useCallback((id: number | null) => {
    setRequestBranch(id);
    setBranchId(id);
    if (id === null) localStorage.removeItem(BRANCH_KEY);
    else localStorage.setItem(BRANCH_KEY, String(id));
  }, []);

  const loadBranches = useCallback(async () => {
    const all = (await api.get<Branch[]>('/api/branches')).filter((b) => b.active);
    setBranches(all);
    // The branch chosen last time on this device, unless it is gone or belongs to another business.
    const saved = Number(localStorage.getItem(BRANCH_KEY));
    setBranch(all.length === 1 ? all[0].id : all.some((b) => b.id === saved) ? saved : null);
  }, [setBranch]);

  const signOut = useCallback(() => {
    setToken(null);
    setRequestBranch(null);
    setUser(null);
    setBusiness(null);
    setPermissions([]);
    setBranches([]);
    setBranchId(null);
  }, []);

  const saveLanguage = useCallback((l: Lang) => {
    api.put<User>('/api/auth/me/language', { language: l }).then(setUser, () => {
      /* the choice still applies on this device; it is saved again on the next switch */
    });
  }, []);

  const enter = useCallback(
    async (me: { user: User; business: Business; permissions: Permission[] }) => {
      setRequestBranch(null);
      await loadBranches().catch(() => {});
      setPermissions(me.permissions);
      setBusiness(me.business);
      setUser(me.user);
      // A signed-in user gets the language saved on their account; one who never picked keeps this device's.
      if (me.user.language) setLang(me.user.language);
      else saveLanguage(lang);
      setLoading(false);
    },
    [lang, setLang, saveLanguage, loadBranches],
  );

  useEffect(() => {
    setUnauthorizedHandler(signOut);
    if (!getToken()) return;
    api
      .get<LoginResponse>('/api/auth/me')
      .then(enter)
      .catch(() => signOut())
      .finally(() => setLoading(false));
    // Runs once on start; enter changes with the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signOut]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      business,
      loading,
      signIn: (res, remember) => {
        setToken(res.token, remember);
        void enter(res);
      },
      signOut,
      setBusiness,
      setUser,
      setLanguage: (l) => {
        setLang(l);
        if (user && user.language !== l) saveLanguage(l);
      },
      has: (...needed) => needed.some((p) => permissions.includes(p)),
      uses: (m) => !!business?.modules.includes(m),
      branches,
      branchId,
      setBranch,
      reloadBranches: () => void loadBranches().catch(() => {}),
    }),
    [user, business, loading, permissions, branches, branchId, signOut, enter, setLang, saveLanguage, setBranch, loadBranches],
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
