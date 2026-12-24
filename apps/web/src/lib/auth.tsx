import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { PublicUser, RegisterInput } from '@derma/contracts';
import { clearTokens, getRefreshToken, hasSession, setTokens } from './api';
import * as authApi from './auth-api';
import { Spinner } from '../components/ui';

interface AuthContextValue {
  user: PublicUser | null;
  bootstrapping: boolean;
  verifyOtp: (phone: string, code: string) => Promise<authApi.VerifyResult>;
  completeRegistration: (input: RegisterInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(hasSession());

  useEffect(() => {
    let cancelled = false;
    const token = getRefreshToken();
    if (!token) {
      setBootstrapping(false);
      return;
    }
    authApi
      .refreshSession(token)
      .then((res) => {
        if (!cancelled) {
          setTokens(res);
          setUser(res.user);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearTokens();
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) setBootstrapping(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onCleared = () => setUser(null);
    window.addEventListener('derma:session-cleared', onCleared);
    return () => window.removeEventListener('derma:session-cleared', onCleared);
  }, []);

  const verifyOtp = useCallback(async (phone: string, code: string) => {
    const res = await authApi.verifyOtp(phone, code);
    if (authApi.isRegistrationChallenge(res)) return res;
    setTokens(res);
    setUser(res.user);
    return res;
  }, []);

  const completeRegistration = useCallback(async (input: RegisterInput) => {
    const res = await authApi.register(input);
    setTokens(res);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    const token = getRefreshToken();
    if (token) {
      try {
        await authApi.logoutSession(token);
      } catch {
        // logout is idempotent server-side; ignore network errors
      }
    }
    clearTokens();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, bootstrapping, verifyOtp, completeRegistration, logout }),
    [user, bootstrapping, verifyOtp, completeRegistration, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, bootstrapping } = useAuth();
  const location = useLocation();
  if (bootstrapping) {
    return (
      <div className="center">
        <Spinner />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <>{children}</>;
}
