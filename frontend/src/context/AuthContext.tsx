import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  fetchMe,
  loginAccount,
  logoutAccount,
  refreshSessionTokens,
  registerAccount,
  setAuthTokenHandlers,
} from '../services/apiClient';
import type { AuthSession, UserProfile } from '../types/vpn';

interface AuthContextValue {
  user: UserProfile | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  recentEmails: string[];
  login: (email: string, password: string, remember?: boolean) => Promise<UserProfile>;
  register: (
    fullName: string,
    email: string,
    password: string,
    confirmPassword?: string,
    acceptedTerms?: boolean
  ) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const STORAGE_KEY = 'silent_vpn_session';
const RECENT_EMAILS_KEY = 'silent_vpn_recent_emails';

function readStoredEmails(): string[] {
  try {
    const raw = window.localStorage?.getItem(RECENT_EMAILS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecentEmail(email: string): string[] {
  const clean = email.trim().toLowerCase();
  if (!clean) return readStoredEmails();
  const next = [clean, ...readStoredEmails().filter((e) => e !== clean)].slice(0, 5);
  try {
    window.localStorage?.setItem(RECENT_EMAILS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors in private mode/tests
  }
  return next;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function parseJwtExpMs(token: string | null): number | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64)) as { exp?: number };
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [recentEmails, setRecentEmails] = useState<string[]>(() => readStoredEmails());
  const [isLoading, setIsLoading] = useState(true);

  const refreshTokenRef = useRef<string | null>(null);
  const rememberRef = useRef<boolean>(true);
  const inflightRefreshRef = useRef<Promise<string | null> | null>(null);

  const persistSession = useCallback((session: AuthSession | null, remember: boolean = true) => {
    if (!session) {
      try {
        sessionStorage.removeItem(STORAGE_KEY);
        window.localStorage?.removeItem(STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      refreshTokenRef.current = null;
      setUser(null);
      setAccessToken(null);
      setRefreshToken(null);
      return;
    }
    rememberRef.current = remember;
    const serialized = JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      remember,
    });
    try {
      if (remember && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, serialized);
        sessionStorage.removeItem(STORAGE_KEY);
      } else {
        sessionStorage.setItem(STORAGE_KEY, serialized);
        window.localStorage?.removeItem(STORAGE_KEY);
      }
    } catch {
      sessionStorage.setItem(STORAGE_KEY, serialized);
    }
    refreshTokenRef.current = session.refresh_token;
    setRecentEmails(saveRecentEmail(session.user.email));
    setAccessToken(session.access_token);
    setRefreshToken(session.refresh_token);
    setUser(session.user);
  }, []);

  const refreshAccessTokenSingleFlight = useCallback(async (): Promise<string | null> => {
    const currentRefresh = refreshTokenRef.current;
    if (!currentRefresh) return null;
    if (!inflightRefreshRef.current) {
      inflightRefreshRef.current = refreshSessionTokens(currentRefresh)
        .then((rotated) => {
          persistSession(rotated, rememberRef.current);
          return rotated.access_token;
        })
        .catch(() => null)
        .finally(() => {
          inflightRefreshRef.current = null;
        });
    }
    return inflightRefreshRef.current;
  }, [persistSession]);

  useEffect(() => {
    setAuthTokenHandlers({
      refreshAccessToken: refreshAccessTokenSingleFlight,
      onAuthFailure: () => persistSession(null),
    });
    return () => setAuthTokenHandlers(null);
  }, [refreshAccessTokenSingleFlight, persistSession]);

  useEffect(() => {
    let raw: string | null = null;
    let fromLocal = false;
    try {
      const loc = window.localStorage?.getItem(STORAGE_KEY) || null;
      if (loc) {
        raw = loc;
        fromLocal = true;
      } else {
        raw = sessionStorage.getItem(STORAGE_KEY);
      }
    } catch {
      raw = sessionStorage.getItem(STORAGE_KEY);
    }
    if (!raw) {
      setIsLoading(false);
      return;
    }
    try {
      const parsed = JSON.parse(raw) as {
        access_token?: string;
        refresh_token?: string;
        remember?: boolean;
      };
      if (!parsed.access_token && !parsed.refresh_token) {
        setIsLoading(false);
        return;
      }
      rememberRef.current = parsed.remember ?? fromLocal;
      refreshTokenRef.current = parsed.refresh_token ?? null;
      if (parsed.access_token) setAccessToken(parsed.access_token);
      setRefreshToken(parsed.refresh_token ?? null);

      const verifyOrRefresh = async () => {
        const expMs = parseJwtExpMs(parsed.access_token ?? null);
        if (!parsed.access_token || (expMs !== null && expMs <= Date.now() + 30000)) {
          const renewed = await refreshAccessTokenSingleFlight();
          if (!renewed) persistSession(null);
          return;
        }
        try {
          const profile = await fetchMe(parsed.access_token);
          setUser(profile);
        } catch {
          const renewed = await refreshAccessTokenSingleFlight();
          if (!renewed) persistSession(null);
        }
      };

      verifyOrRefresh().finally(() => setIsLoading(false));
    } catch {
      persistSession(null);
      setIsLoading(false);
    }
  }, [persistSession, refreshAccessTokenSingleFlight]);

  // Proactive background renewal 2 minutes prior to JWT expiration
  useEffect(() => {
    if (!accessToken || !refreshToken) return;
    const expMs = parseJwtExpMs(accessToken);
    if (!expMs) return;
    const delayMs = Math.max(15000, expMs - Date.now() - 120000);
    const timer = window.setTimeout(() => {
      void refreshAccessTokenSingleFlight();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [accessToken, refreshToken, refreshAccessTokenSingleFlight]);

  const login = useCallback(
    async (email: string, password: string, remember: boolean = true): Promise<UserProfile> => {
      const session = await loginAccount({ email, password });
      persistSession(session, remember);
      return session.user;
    },
    [persistSession]
  );

  const register = useCallback(
    async (
      fullName: string,
      email: string,
      password: string,
      confirmPassword?: string,
      acceptedTerms?: boolean
    ): Promise<UserProfile> => {
      const session = await registerAccount({
        full_name: fullName,
        email,
        password,
        confirm_password: confirmPassword ?? password,
        accepted_terms: acceptedTerms ?? true,
      });
      setRecentEmails(saveRecentEmail(session.user.email));
      return session.user;
    },
    []
  );

  const logout = useCallback(async () => {
    const curAccess = accessToken || '';
    const curRefresh = refreshTokenRef.current;
    if (curRefresh) {
      try {
        await logoutAccount(curRefresh, curAccess);
      } catch {
        // Clear local session regardless of network failure
      }
    }
    persistSession(null);
  }, [accessToken, persistSession]);

  const refreshProfile = useCallback(async () => {
    if (!accessToken) return;
    const profile = await fetchMe(accessToken);
    setUser(profile);
  }, [accessToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isAuthenticated: Boolean(user && accessToken),
        isLoading,
        recentEmails,
        login,
        register,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
