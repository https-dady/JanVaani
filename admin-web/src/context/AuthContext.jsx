import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { SOCKET_URL, api, tokenStore } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState(null);

  const initSocket = useCallback(() => {
    const token = tokenStore.getAccess();
    if (!token) return;
    const s = io(SOCKET_URL, { auth: { token }, transports: ['websocket', 'polling'] });
    setSocket(s);
  }, []);

  const loadMe = useCallback(async () => {
    if (!tokenStore.getAccess()) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.get('/auth/me');
      if (res.data.data.role === 'CITIZEN') {
        tokenStore.clear();
        setUser(null);
      } else {
        setUser(res.data.data);
        initSocket();
      }
    } catch {
      tokenStore.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [initSocket]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const login = async (mobileOrEmail, password) => {
    const res = await api.post('/auth/login', { mobileNumber: mobileOrEmail, password });
    const { user: u, accessToken, refreshToken } = res.data.data;
    if (u.role === 'CITIZEN') {
      throw new Error('Citizen accounts cannot access the Administrative Web Console.');
    }
    tokenStore.set(accessToken, refreshToken);
    setUser(u);
    initSocket();
    return u;
  };

  const logout = async () => {
    try {
      const refreshToken = tokenStore.getRefresh();
      if (refreshToken) await api.post('/auth/logout', { refreshToken });
    } catch {
      // ignore
    } finally {
      tokenStore.clear();
      if (socket) socket.disconnect();
      setSocket(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, socket, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
