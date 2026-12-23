import React from 'react';
import { Text } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';

const mockSecureStorage = {};

jest.mock('react-native', () => {
  const actual = jest.requireActual('react-native');
  return actual;
});

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    on: jest.fn(),
    off: jest.fn(),
    emit: jest.fn(),
    disconnect: jest.fn()
  }))
}));

jest.mock('expo-device', () => ({
  isDevice: true
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    easConfig: { projectId: '6a37c427-4a39-4039-ba9a-edfdb7258e5e' },
    expoConfig: {
      extra: {
        eas: { projectId: '6a37c427-4a39-4039-ba9a-edfdb7258e5e' }
      }
    }
  }
}));

const mockSetChannel = jest.fn(async () => {});
const mockGetPermissions = jest.fn(async () => ({ status: 'granted' }));
const mockRequestPermissions = jest.fn(async () => ({ status: 'granted' }));
const mockGetExpoPushToken = jest.fn(async () => ({
  data: 'ExponentPushToken[physical-android-token-001]'
}));

jest.mock('expo-notifications', () => ({
  AndroidImportance: { MAX: 5 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: (...args) => mockSetChannel(...args),
  getPermissionsAsync: (...args) => mockGetPermissions(...args),
  requestPermissionsAsync: (...args) => mockRequestPermissions(...args),
  getExpoPushTokenAsync: (...args) => mockGetExpoPushToken(...args),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null)
}));

jest.mock('../src/api/client', () => ({
  API_BASE_URL: 'http://localhost:5000/api/v1',
  SOCKET_BASE_URL: 'http://localhost:5000',
  ACCESS_TOKEN_KEY: 'janvaani_access_token',
  REFRESH_TOKEN_KEY: 'janvaani_refresh_token',
  subscribeAuthExpired: jest.fn(() => () => {}),
  getStoredToken: jest.fn(async (key) => mockSecureStorage[key] || null),
  setStoredToken: jest.fn(async (key, val) => {
    mockSecureStorage[key] = val;
  }),
  deleteStoredToken: jest.fn(async (key) => {
    delete mockSecureStorage[key];
  }),
  api: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn()
  }
}));

const { Platform } = require('react-native');
const Device = require('expo-device');
const { api, ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } = require('../src/api/client');
const { AuthProvider, useAuth } = require('../src/context/AuthContext');
const {
  PUSH_TOKEN_STORAGE_KEY,
  clearCachedPushRegistration,
  isCitizenUser,
  registerPushNotifications
} = require('../src/utils/pushNotifications');

describe('Push Notifications Role Protection, Registration & AuthContext Flow', () => {
  const originalPlatformOs = Platform.OS;

  beforeEach(async () => {
    Platform.OS = 'android';
    Device.isDevice = true;
    Object.keys(mockSecureStorage).forEach((k) => delete mockSecureStorage[k]);
    jest.clearAllMocks();
    await clearCachedPushRegistration();
    mockGetPermissions.mockResolvedValue({ status: 'granted' });
    mockRequestPermissions.mockResolvedValue({ status: 'granted' });
    mockGetExpoPushToken.mockResolvedValue({
      data: 'ExponentPushToken[physical-android-token-001]'
    });
  });

  afterAll(() => {
    Platform.OS = originalPlatformOs;
  });

  it('TEST A & B: Never calls preferences API for SUPER_ADMIN or AUTHORITY on login or app restart', async () => {
    // Direct utility checks
    const superAdmin = { id: 'sa-1', role: 'SUPER_ADMIN' };
    const authority = { id: 'auth-1', role: 'AUTHORITY' };

    expect(isCitizenUser(superAdmin)).toBe(false);
    expect(isCitizenUser(authority)).toBe(false);

    const saRes = await registerPushNotifications({ user: superAdmin });
    const authRes = await registerPushNotifications({ user: authority });
    expect(saRes).toEqual({ status: 'skipped', reason: 'non_citizen_role', token: null });
    expect(authRes).toEqual({ status: 'skipped', reason: 'non_citizen_role', token: null });
    expect(api.patch).not.toHaveBeenCalled();
    expect(mockGetExpoPushToken).not.toHaveBeenCalled();

    // App restart with stored Super Admin session -> AuthProvider loads /auth/me -> zero /preferences calls
    mockSecureStorage[ACCESS_TOKEN_KEY] = 'sa-jwt';
    mockSecureStorage[REFRESH_TOKEN_KEY] = 'sa-refresh';
    api.get.mockResolvedValueOnce({ data: { data: superAdmin } });

    function Probe() {
      const { user, loading } = useAuth();
      return <Text>{loading ? 'loading' : user?.role || 'none'}</Text>;
    }

    const screen = render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText('SUPER_ADMIN')).toBeTruthy());
    expect(api.patch).not.toHaveBeenCalled();
    expect(mockGetExpoPushToken).not.toHaveBeenCalled();
    screen.unmount();

    delete mockSecureStorage[ACCESS_TOKEN_KEY];
    delete mockSecureStorage[REFRESH_TOKEN_KEY];

    // Authority login via signInWithTokens -> zero /preferences calls
    let authCtx;
    function CaptureCtx() {
      authCtx = useAuth();
      return <Text>{authCtx.user?.role || 'anon'}</Text>;
    }
    const authScreen = render(
      <AuthProvider>
        <CaptureCtx />
      </AuthProvider>
    );
    await waitFor(() => expect(authScreen.getByText('anon')).toBeTruthy());

    await act(async () => {
      await authCtx.signInWithTokens({
        user: authority,
        accessToken: 'auth-jwt',
        refreshToken: 'auth-refresh'
      });
    });

    expect(api.patch).not.toHaveBeenCalled();
    authScreen.unmount();
  });

  it('TEST C: Registers Android channel, requests Android 13+ permission, registers Citizen token, and deduplicates repeat calls', async () => {
    const citizen = { id: 'cit-1', role: 'CITIZEN', pushTokenCount: 0 };

    mockGetPermissions.mockResolvedValueOnce({ status: 'undetermined' });
    mockRequestPermissions.mockResolvedValueOnce({ status: 'granted' });
    api.get.mockResolvedValue({ data: { data: citizen } });
    api.patch.mockResolvedValue({ data: { success: true, data: { pushTokenCount: 1 } } });

    const first = await registerPushNotifications({ user: citizen });
    expect(first).toEqual({
      status: 'registered',
      token: 'ExponentPushToken[physical-android-token-001]'
    });

    // Android channel configured and token registered once against authenticated citizen
    expect(mockSetChannel).toHaveBeenCalledWith(
      'default',
      expect.objectContaining({ name: 'JanVaani Notifications', sound: 'default' })
    );
    expect(mockRequestPermissions).toHaveBeenCalledTimes(1);
    expect(mockGetExpoPushToken).toHaveBeenCalledWith({
      projectId: '6a37c427-4a39-4039-ba9a-edfdb7258e5e'
    });
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/auth/me/preferences', {
      expoPushToken: 'ExponentPushToken[physical-android-token-001]'
    });

    // Repeat call in same session avoids duplicate API write
    const second = await registerPushNotifications({ user: citizen });
    expect(second).toEqual({
      status: 'already_registered',
      token: 'ExponentPushToken[physical-android-token-001]'
    });
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('TEST D: App restart skips redundant PATCH when token is already active on backend, and re-syncs if DB removed token', async () => {
    const citizenActive = { id: 'cit-1', role: 'CITIZEN', pushTokenCount: 1 };
    mockSecureStorage[ACCESS_TOKEN_KEY] = 'cit-jwt';
    mockSecureStorage[REFRESH_TOKEN_KEY] = 'cit-refresh';
    mockSecureStorage[PUSH_TOKEN_STORAGE_KEY] = JSON.stringify({
      userId: 'cit-1',
      token: 'ExponentPushToken[physical-android-token-001]',
      updatedAt: Date.now()
    });

    api.get.mockResolvedValueOnce({ data: { data: citizenActive } });

    function Probe() {
      const { user, loading } = useAuth();
      return <Text>{loading ? 'loading' : user?.role || 'none'}</Text>;
    }

    const screen = render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText('CITIZEN')).toBeTruthy());
    //Wait for async push check to settle
    await waitFor(() => expect(mockGetExpoPushToken).toHaveBeenCalled());
    expect(api.patch).not.toHaveBeenCalled();
    screen.unmount();

    // Now simulate server-side DeviceNotRegistered removal (pushTokenCount becomes 0) -> restart re-registers cleanly!
    await clearCachedPushRegistration();
    mockSecureStorage[PUSH_TOKEN_STORAGE_KEY] = JSON.stringify({
      userId: 'cit-1',
      token: 'ExponentPushToken[physical-android-token-001]',
      updatedAt: Date.now()
    });
    const citizenZeroTokens = { id: 'cit-1', role: 'CITIZEN', pushTokenCount: 0 };
    api.get.mockResolvedValue({ data: { data: citizenZeroTokens } });
    api.patch.mockResolvedValueOnce({ data: { success: true } });

    const resReRegister = await registerPushNotifications({
      user: citizenZeroTokens,
      skipRoleVerification: true
    });
    expect(resReRegister.status).toBe('registered');
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('handles 401, 403, and network errors cleanly without crashes and detaches token on logout', async () => {
    const citizen = { id: 'cit-err', role: 'CITIZEN', pushTokenCount: 0 };
    api.get.mockResolvedValue({ data: { data: citizen } });

    api.patch.mockRejectedValueOnce({ response: { status: 401, data: { message: 'Expired' } } });
    const res401 = await registerPushNotifications({ user: citizen, forceSync: true });
    expect(res401.status).toBe('auth_error');
    expect(res401.httpStatus).toBe(401);

    api.patch.mockRejectedValueOnce({ response: { status: 403, data: { message: 'Only citizens' } } });
    const res403 = await registerPushNotifications({ user: citizen, forceSync: true });
    expect(res403.status).toBe('forbidden');
    expect(res403.httpStatus).toBe(403);

    api.patch.mockRejectedValueOnce({ code: 'ERR_NETWORK', message: 'Network Error' });
    const resNet = await registerPushNotifications({ user: citizen, forceSync: true });
    expect(resNet.status).toBe('network_error');

    // Logout passes cached token to revoke only that device
    mockSecureStorage[ACCESS_TOKEN_KEY] = 'cit-jwt';
    mockSecureStorage[REFRESH_TOKEN_KEY] = 'cit-refresh';
    mockSecureStorage[PUSH_TOKEN_STORAGE_KEY] = JSON.stringify({
      userId: 'cit-err',
      token: 'ExponentPushToken[physical-android-token-001]'
    });
    api.get.mockResolvedValue({ data: { data: citizen } });
    api.post.mockResolvedValueOnce({ data: { success: true } });

    let ctxRef;
    function Probe() {
      ctxRef = useAuth();
      return <Text>{ctxRef.user?.id || 'none'}</Text>;
    }
    const screen = render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByText('cit-err')).toBeTruthy());

    await act(async () => {
      await ctxRef.logout();
    });

    expect(api.post).toHaveBeenCalledWith('/auth/logout', {
      refreshToken: 'cit-refresh',
      expoPushToken: 'ExponentPushToken[physical-android-token-001]'
    });
    expect(mockSecureStorage[PUSH_TOKEN_STORAGE_KEY]).toBeUndefined();
    screen.unmount();
  });
});
