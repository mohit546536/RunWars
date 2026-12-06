import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { authApi, UserProfile } from '../services/api';
import { storage } from '../services/storage';

interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  isLoading: boolean;
  login: (data: { email: string; password: string }) => Promise<UserProfile>;
  setSession: (token: string, user: UserProfile) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateUser: (updatedFields: Partial<UserProfile>) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore authenticated session on mount so browser refresh preserves logged-in state
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const storedToken = await storage.getToken();
        const storedUser = await storage.getUser();
        if (isMounted && storedToken && storedUser) {
          setToken(storedToken);
          setUser(storedUser);
        }
      } catch (err) {
        console.warn('[AuthContext] Session restore error:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  const setSession = async (newToken: string, newUser: UserProfile) => {
    setToken(newToken);
    setUser(newUser);
    await storage.saveSession(newToken, newUser);
  };

  const login = async (data: { email: string; password: string }): Promise<UserProfile> => {
    const res = await authApi.login(data);
    if (!res.token || !res.user) {
      throw new Error(res.message || 'Login failed.');
    }
    await setSession(res.token, res.user);
    return res.user;
  };

  const logout = async () => {
    try {
      await storage.clearSession();
    } catch (e) {
      console.warn('[Auth] Failed to clear session:', e);
    } finally {
      setToken(null);
      setUser(null);
    }
  };

  const refreshUser = async () => {
    if (!token) return;
    try {
      const res = await authApi.getMe(token);
      if (res.user) {
        setUser(res.user);
        await storage.saveSession(token, res.user);
      }
    } catch (e) {
      console.warn('[Auth] Refresh user error:', e);
    }
  };

  const updateUser = async (updatedFields: Partial<UserProfile>) => {
    if (!user || !token) return;
    const merged = { ...user, ...updatedFields };
    setUser(merged);
    await storage.saveSession(token, merged);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        login,
        setSession,
        logout,
        refreshUser,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
