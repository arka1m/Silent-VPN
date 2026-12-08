import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  fetchMe,
  loginAccount,
  logoutAccount,
  refreshSessionTokens,
  registerAccount,
} from '../services/apiClient';
import type { AuthSession, UserProfile } from '../types/vpn';

interface AuthContextValue {
  user: UserProfile | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  recentEmails: string[];
  login: (email: string, password: string, remember?: boolean) => Promise<UserProfile>;
  register: (fullName: string, email: string, password: string) => Promise<UserProfile>;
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [recentEmails, setRecentEmails] = useState<string[]>(() => readStoredEmails());
  const [isLoading, setIsLoading] = useState(true);

  const persistSession = useCallback((session: AuthSession | null, remember: boolean = true) => {
    if (!session) {
      try {
        sessionStorage.removeItem(STORAGE_KEY);
        window.localStorage?.removeItem(STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      setUser(null);
      setAccessToken(null);
      setRefreshToken(null);
      return;
    }
    const serialized = JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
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
    setRecentEmails(saveRecentEmail(session.user.email));
    setAccessToken(session.access_token);
    setRefreshToken(session.refresh_token);
    setUser(session.user);
  }, []);

  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.localStorage?.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
    } catch {
      raw = sessionStorage.getItem(STORAGE_KEY);
    }
    if (!raw) {
      setIsLoading(false);
      return;
    }
    try {
      const parsed = JSON.parse(raw) as { access_token?: string; refresh_token?: string };
      if (!parsed.access_token) {
        setIsLoading(false);
        return;
      }
      setAccessToken(parsed.access_token);
      setRefreshToken(parsed.refresh_token ?? null);
      fetchMe(parsed.access_token)
        .then((profile) => setUser(profile))
        .catch(async () => {
          if (parsed.refresh_token) {
            try {
              const rotated = await refreshSessionTokens(parsed.refresh_token);
              persistSession(rotated, true);
              return;
            } catch {
              // Fall through to clear invalid session
            }
          }
          persistSession(null);
        })
        .finally(() => setIsLoading(false));
    } catch {
      persistSession(null);
      setIsLoading(false);
    }
  }, [persistSession]);

  const login = useCallback(
    async (email: string, password: string, remember: boolean = true): Promise<UserProfile> => {
      const session = await loginAccount({ email, password });
      persistSession(session, remember);
      return session.user;
    },
    [persistSession]
  );

  const register = useCallback(
    async (fullName: string, email: string, password: string): Promise<UserProfile> => {
      const session = await registerAccount({ full_name: fullName, email, password });
      persistSession(session, true);
      return session.user;
    },
    [persistSession]
  );

  const logout = useCallback(async () => {
    if (accessToken && refreshToken) {
      try {
        await logoutAccount(refreshToken, accessToken);
      } catch {
        // Clear local session regardless of network failure
      }
    }
    persistSession(null);
  }, [accessToken, refreshToken, persistSession]);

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
