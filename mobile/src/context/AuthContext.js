import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState
} from 'react';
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
import {
  clearCachedPushRegistration,
  getCachedPushRegistration,
  isCitizenUser,
  registerPushNotifications
} from '../utils/pushNotifications';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState(null);
  const socketRef = useRef(null);

  const disconnectSocket = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setSocket(null);
  }, []);

  const connectSocket = useCallback(async () => {
    const token = await getStoredToken(ACCESS_TOKEN_KEY);
    if (!token) return;

    if (socketRef.current) {
      socketRef.current.disconnect();
    }

    const s = io(SOCKET_BASE_URL, {
      auth: { token },
      transports: ['websocket', 'polling']
    });

    socketRef.current = s;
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
      const verifiedUser = res.data.data;
      setUser(verifiedUser);

      await connectSocket();

      // Strictly register push tokens ONLY for authenticated citizens verified by /auth/me
      if (isCitizenUser(verifiedUser)) {
        void registerPushNotifications({ user: verifiedUser, skipRoleVerification: true });
      }
    } catch (error) {
      console.error(
        'Session loading failed:',
        error.response?.data || error.message
      );

      await deleteStoredToken(ACCESS_TOKEN_KEY);
      await deleteStoredToken(REFRESH_TOKEN_KEY);
      await clearCachedPushRegistration();
      disconnectSocket();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [connectSocket, disconnectSocket]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    const unsubscribe = subscribeAuthExpired(() => {
      disconnectSocket();
      void clearCachedPushRegistration();
      setUser(null);
    });
    return () => {
      unsubscribe();
      disconnectSocket();
    };
  }, [disconnectSocket]);

  const signInWithTokens = useCallback(
    async ({ user: nextUser, accessToken, refreshToken }) => {
      await setStoredToken(ACCESS_TOKEN_KEY, accessToken);
      await setStoredToken(REFRESH_TOKEN_KEY, refreshToken);

      setUser(nextUser);
      await connectSocket();

      // Verify authoritative backend role before requesting permissions or registering push token
      if (isCitizenUser(nextUser)) {
        void registerPushNotifications({ user: nextUser });
      }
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
      const [refreshToken, cachedPush] = await Promise.all([
        getStoredToken(REFRESH_TOKEN_KEY),
        getCachedPushRegistration()
      ]);

      if (refreshToken) {
        await api.post('/auth/logout', {
          refreshToken,
          ...(cachedPush?.token ? { expoPushToken: cachedPush.token } : {})
        });
      }
    } catch {
      // Ignore logout network errors
    } finally {
      await deleteStoredToken(ACCESS_TOKEN_KEY);
      await deleteStoredToken(REFRESH_TOKEN_KEY);
      await clearCachedPushRegistration();

      disconnectSocket();
      setUser(null);
    }
  }, [disconnectSocket]);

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

  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return ctx;
}
