import axios from 'axios';

/** API base URL from env. Set VITE_API_URL in build (e.g. http://host:5010/api). No localhost fallback. */
const API = import.meta.env.VITE_API_URL ?? '';
const BASE_URL = (typeof API === 'string' && API.trim() !== '') ? API.replace(/\/$/, '') : '/api';

/** Base URL of the server without /api (for uploads, etc.). */
export const getServerRoot = () => BASE_URL.replace(/\/api\/?$/, '');

export const getApiBaseUrl = () => BASE_URL;

export const clearAuthStorage = () => {
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('user');
};

const redirectToLoginPreservingPath = () => {
  const cur = window.location.pathname + window.location.search;
  window.location.href = cur.startsWith('/login')
    ? '/login'
    : `/login?returnTo=${encodeURIComponent(cur)}`;
};

const AUTH_SKIP_REFRESH_PATHS = ['/auth/login', '/auth/refresh', '/auth/register'];

const isAuthEndpoint = (url = '') =>
  AUTH_SKIP_REFRESH_PATHS.some((p) => url.includes(p));

const api = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

// ── Request: attach access token ────────────────────────────────────────────
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ── Response: silent token refresh on 401 ───────────────────────────────────
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((p) => (error ? p.reject(error) : p.resolve(token)));
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;

    if (
      error.response?.status === 401 &&
      original &&
      !original._retry &&
      !isAuthEndpoint(original.url)
    ) {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        clearAuthStorage();
        redirectToLoginPreservingPath();
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            original.headers.Authorization = `Bearer ${token}`;
            return api(original);
          })
          .catch((err) => Promise.reject(err));
      }

      original._retry = true;
      isRefreshing = true;

      try {
        const { data } = await axios.post(
          `${BASE_URL}/auth/refresh`,
          { refreshToken },
          { withCredentials: true }
        );
        localStorage.setItem('accessToken', data.accessToken);
        localStorage.setItem('refreshToken', data.refreshToken);
        api.defaults.headers.common.Authorization = `Bearer ${data.accessToken}`;
        processQueue(null, data.accessToken);
        original.headers.Authorization = `Bearer ${data.accessToken}`;
        return api(original);
      } catch (refreshError) {
        processQueue(refreshError, null);
        clearAuthStorage();
        redirectToLoginPreservingPath();
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default api;
