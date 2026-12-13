import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as authApi from '../api/auth';
import { onSessionExpired } from '../api/client';
import { AuthContext, type AuthState } from './auth-context';

export const SESSION_EXPIRED_NOTICE = 'Your session has expired. Please log in again.';

/**
 * Knows who is logged in (architecture §8). The session itself is the HttpOnly cookie, which
 * JavaScript never sees (ADR-007); on load GET /api/auth/me tells us whether it is valid.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    authApi
      .getCurrentSession()
      .then((session) => active && setState({ status: 'authenticated', user: session.user }))
      .catch(() => active && setState({ status: 'anonymous' }));
    return () => {
      active = false;
    };
  }, []);

  // Any request answered with 401 UNAUTHENTICATED means the session ended (expiry, EC-FE-05).
  useEffect(
    () =>
      onSessionExpired(() =>
        setState((current) =>
          current.status === 'authenticated'
            ? { status: 'anonymous', notice: SESSION_EXPIRED_NOTICE }
            : current,
        ),
      ),
    [],
  );

  const login = useCallback(async (email: string, password: string) => {
    const session = await authApi.login({ email, password });
    setState({ status: 'authenticated', user: session.user });
  }, []);

  const demoAdminLogin = useCallback(async () => {
    const session = await authApi.demoAdminLogin();
    setState({ status: 'authenticated', user: session.user });
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      await authApi.register({ name, email, password });
      // Registration sets no cookies (api-design §3); log in with the same credentials.
      await login(email, password);
    },
    [login],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setState({ status: 'anonymous' });
    }
  }, []);

  const value = useMemo(
    () => ({ state, login, demoAdminLogin, register, logout }),
    [state, login, demoAdminLogin, register, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
