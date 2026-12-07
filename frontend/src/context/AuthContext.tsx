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
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (fullName: string, email: string, password: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const STORAGE_KEY = 'silent_vpn_session';

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const persistSession = useCallback((session: AuthSession | null) => {
    if (!session) {
      sessionStorage.removeItem(STORAGE_KEY);
      setUser(null);
      setAccessToken(null);
      setRefreshToken(null);
      return;
    }
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      })
    );
    setAccessToken(session.access_token);
    setRefreshToken(session.refresh_token);
    setUser(session.user);
  }, []);

  useEffect(() => {
    const raw = sessionStorage.getItem(STORAGE_KEY);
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
              persistSession(rotated);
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
    async (email: string, password: string): Promise<UserProfile> => {
      const session = await loginAccount({ email, password });
      persistSession(session);
      return session.user;
    },
    [persistSession]
  );

  const register = useCallback(
    async (fullName: string, email: string, password: string): Promise<UserProfile> => {
      const session = await registerAccount({ full_name: fullName, email, password });
      persistSession(session);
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
