import axios from 'axios';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

function resolveApiBaseUrl() {
  if (Constants.expoConfig?.extra?.apiBaseUrl) return Constants.expoConfig.extra.apiBaseUrl;
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  if (Platform.OS === 'web') return 'http://localhost:5000/api/v1';

  const hostUri = Constants.expoConfig?.hostUri || Constants.expoGoConfig?.debuggerHost;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:5000/api/v1`;
    }
  }

  return Platform.OS === 'android' ? 'http://10.0.2.2:5000/api/v1' : 'http://localhost:5000/api/v1';
}

export const API_BASE_URL = resolveApiBaseUrl();
const DEFAULT_API_BASE = API_BASE_URL;
export const ACCESS_TOKEN_KEY = 'janvaani_access_token';
export const REFRESH_TOKEN_KEY = 'janvaani_refresh_token';

const authExpiredListeners = new Set();
export function subscribeAuthExpired(listener) {
  authExpiredListeners.add(listener);
  return () => authExpiredListeners.delete(listener);
}

export async function getStoredToken(key) {
  if (Platform.OS === 'web') {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  }
  return SecureStore.getItemAsync(key);
}

export async function setStoredToken(key, value) {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteStoredToken(key) {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export const api = axios.create({
  baseURL: DEFAULT_API_BASE,
  timeout: 15000
});

let refreshingPromise = null;

api.interceptors.request.use(async (config) => {
  const token = await getStoredToken(ACCESS_TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original?._retry && !original?.url?.includes('/auth/refresh')) {
      original._retry = true;
      try {
        if (!refreshingPromise) {
          refreshingPromise = (async () => {
            const refreshToken = await getStoredToken(REFRESH_TOKEN_KEY);
            if (!refreshToken) throw new Error('No refresh token');
            const res = await axios.post(`${DEFAULT_API_BASE}/auth/refresh`, { refreshToken });
            const { accessToken, refreshToken: nextRefresh } = res.data.data;
            await setStoredToken(ACCESS_TOKEN_KEY, accessToken);
            await setStoredToken(REFRESH_TOKEN_KEY, nextRefresh);
            return accessToken;
          })().finally(() => {
            refreshingPromise = null;
          });
        }
        const newAccess = await refreshingPromise;
        original.headers.Authorization = `Bearer ${newAccess}`;
        return api(original);
      } catch {
        await deleteStoredToken(ACCESS_TOKEN_KEY);
        await deleteStoredToken(REFRESH_TOKEN_KEY);
        authExpiredListeners.forEach((fn) => fn());
      }
    }
    return Promise.reject(error);
  }
);

export const SOCKET_BASE_URL = DEFAULT_API_BASE.replace(/\/api\/v1\/?$/, '');
