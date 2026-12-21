import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  SOCKET_BASE_URL,
  api,
  deleteStoredToken,
  getStoredToken,
  setStoredToken,
  subscribeAuthExpired
} from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState(null);

  const connectSocket = useCallback(async () => {
    const token = await getStoredToken(ACCESS_TOKEN_KEY);
    if (!token) return;
    const s = io(SOCKET_BASE_URL, {
      auth: { token },
      transports: ['websocket', 'polling']
    });
    setSocket(s);
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const token = await getStoredToken(ACCESS_TOKEN_KEY);
      if (!token) {
        setUser(null);
        return;
      }
      const res = await api.get('/auth/me');
      setUser(res.data.data);
      await connectSocket();
    } catch {
      await deleteStoredToken(ACCESS_TOKEN_KEY);
      await deleteStoredToken(REFRESH_TOKEN_KEY);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [connectSocket]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    return subscribeAuthExpired(() => {
      if (socket) socket.disconnect();
      setSocket(null);
      setUser(null);
    });
  }, [socket]);

  const signInWithTokens = useCallback(
    async ({ user: nextUser, accessToken, refreshToken }) => {
      await setStoredToken(ACCESS_TOKEN_KEY, accessToken);
      await setStoredToken(REFRESH_TOKEN_KEY, refreshToken);
      setUser(nextUser);
      await connectSocket();
    },
    [connectSocket]
  );

  const refreshProfile = useCallback(async () => {
    const res = await api.get('/auth/me');
    setUser(res.data.data);
    return res.data.data;
  }, []);

  const logout = useCallback(async () => {
    try {
      const refreshToken = await getStoredToken(REFRESH_TOKEN_KEY);
      if (refreshToken) {
        await api.post('/auth/logout', { refreshToken });
      }
    } catch {
      // ignore logout network errors
    } finally {
      await deleteStoredToken(ACCESS_TOKEN_KEY);
      await deleteStoredToken(REFRESH_TOKEN_KEY);
      if (socket) {
        socket.disconnect();
        setSocket(null);
      }
      setUser(null);
    }
  }, [socket]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        socket,
        signInWithTokens,
        refreshProfile,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
