import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import api, { clearAuthStorage } from '../api/axios';

const AuthContext = createContext(null);

const loadUser = () => {
  try { return JSON.parse(localStorage.getItem('user')); } catch { return null; }
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(loadUser);

  // Re-validate stored session on mount so deactivated users or stale roles are caught
  useEffect(() => {
    const token = localStorage.getItem('accessToken');
    if (!token) return;
    const controller = new AbortController();
    api.get('/auth/me', { signal: controller.signal })
      .then(({ data }) => {
        if (data?.user) {
          localStorage.setItem('user', JSON.stringify(data.user));
          setUser(data.user);
        }
      })
      .catch((err) => {
        if (err.code === 'ERR_CANCELED') return;
        if (err.response?.status === 401 || err.response?.status === 403) {
          clearAuthStorage();
          setUser(null);
        }
      });
    return () => controller.abort();
  }, []);

  const login = useCallback(async (credentials) => {
    const { data } = await api.post('/auth/login', credentials);
    localStorage.setItem('accessToken', data.accessToken);
    localStorage.setItem('refreshToken', data.refreshToken);
    localStorage.setItem('user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    clearAuthStorage();
    setUser(null);
  }, []);

  /** Returns true if current user has one of the given roles. */
  const hasRole = useCallback(
    (...roles) => !!user && roles.includes(user.role),
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, login, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
