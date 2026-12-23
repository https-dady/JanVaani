import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { api, deleteStoredToken, getStoredToken, setStoredToken } from '../api/client';

export const PUSH_TOKEN_STORAGE_KEY = 'janvaani_push_token_meta';
const EXPO_PUSH_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

let inFlightPromise = null;
let inFlightUserId = null;
let lastRegisteredSessionKey = null;

/**
 * Configure foreground notification alert/sound/badge handling on native platforms.
 */
export function configureForegroundNotificationHandler() {
  if (Platform.OS === 'web' || typeof Notifications?.setNotificationHandler !== 'function') {
    return;
  }
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true
    })
  });
}

configureForegroundNotificationHandler();

/**
 * Authoritative check for whether an authenticated backend user is a Citizen.
 */
export function isCitizenUser(user) {
  if (!user || !user.id) return false;
  return String(user.role || '').trim().toUpperCase() === 'CITIZEN';
}

export function isValidExpoPushTokenFormat(token) {
  return typeof token === 'string' && EXPO_PUSH_TOKEN_REGEX.test(token.trim());
}

export function resolveEasProjectId() {
  return (
    Constants.easConfig?.projectId ||
    Constants.expoConfig?.extra?.eas?.projectId ||
    Constants.manifest2?.extra?.easClient?.projectId ||
    null
  );
}

export async function getCachedPushRegistration() {
  try {
    const raw = await getStoredToken(PUSH_TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.userId || !parsed?.token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function clearCachedPushRegistration() {
  lastRegisteredSessionKey = null;
  inFlightPromise = null;
  inFlightUserId = null;
  try {
    await deleteStoredToken(PUSH_TOKEN_STORAGE_KEY);
  } catch {
    // Non-fatal cleanup error
  }
}

export async function ensureAndroidNotificationChannel() {
  if (Platform.OS !== 'android' || typeof Notifications?.setNotificationChannelAsync !== 'function') {
    return;
  }
  // Android 8+/13+ expects the notification channel to exist prior to permission requests and FCM V1 delivery.
  await Notifications.setNotificationChannelAsync('default', {
    name: 'JanVaani Notifications',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#FD8549',
    sound: 'default',
    enableVibrate: true,
    showBadge: true
  });
}

async function resolveAuthoritativeCitizen(candidateUser, skipRoleVerification) {
  if (!isCitizenUser(candidateUser)) return null;
  if (skipRoleVerification) return candidateUser;

  const res = await api.get('/auth/me');
  const verifiedUser = res.data?.data;
  if (!isCitizenUser(verifiedUser)) return null;
  return verifiedUser;
}

function classifyPushError(error) {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.message;

  if (status === 401) {
    console.warn('Push registration stopped: unauthenticated or expired session (401).');
    return {
      status: 'auth_error',
      httpStatus: 401,
      reason: serverMessage || 'Unauthorized session',
      token: null
    };
  }

  if (status === 403) {
    console.warn('Push registration blocked (403):', serverMessage || 'Only citizens can update preferences.');
    return {
      status: 'forbidden',
      httpStatus: 403,
      reason: serverMessage || 'Forbidden for non-citizen role',
      token: null
    };
  }

  if (!error?.response || error?.code === 'ECONNABORTED' || error?.code === 'ERR_NETWORK') {
    console.warn('Push registration skipped due to network error:', error?.message || error?.code);
    return {
      status: 'network_error',
      httpStatus: null,
      reason: error?.message || error?.code || 'Network unavailable',
      token: null
    };
  }

  console.error('Push notification registration failed:', serverMessage || error?.message || 'Unknown error');
  return {
    status: 'error',
    httpStatus: status || null,
    reason: serverMessage || error?.message || 'Push registration failed',
    token: null
  };
}

/**
 * Register a physical Android/iOS citizen device's Expo Push Token with the backend.
 * Non-citizen accounts (`AUTHORITY`, `SUPER_ADMIN`) exit immediately without calling `/auth/me/preferences`.
 */
export async function registerPushNotifications(options = {}) {
  const { user, forceSync = false, skipRoleVerification = false } = options;

  if (!isCitizenUser(user)) {
    return { status: 'skipped', reason: 'non_citizen_role', token: null };
  }

  if (Platform.OS === 'web') {
    return { status: 'skipped', reason: 'web_platform', token: null };
  }

  if (!Device.isDevice) {
    return { status: 'skipped', reason: 'not_physical_device', token: null };
  }

  const targetUserId = String(user.id);
  if (inFlightPromise && inFlightUserId === targetUserId && !forceSync) {
    return inFlightPromise;
  }

  const run = async () => {
    try {
      const verifiedUser = await resolveAuthoritativeCitizen(user, skipRoleVerification);
      if (!verifiedUser) {
        return { status: 'skipped', reason: 'non_citizen_role', token: null };
      }

      await ensureAndroidNotificationChannel();

      const existingPerm = await Notifications.getPermissionsAsync();
      let finalStatus = existingPerm?.status;

      if (finalStatus !== 'granted') {
        const requestedPerm = await Notifications.requestPermissionsAsync({
          ios: { allowAlert: true, allowBadge: true, allowSound: true }
        });
        finalStatus = requestedPerm?.status;
      }

      if (finalStatus !== 'granted') {
        return { status: 'denied', reason: 'permission_denied', token: null };
      }

      const projectId = resolveEasProjectId();
      if (!projectId) {
        throw new Error('EAS project ID not found in Expo configuration.');
      }

      const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
      const expoPushToken = tokenResponse?.data ? String(tokenResponse.data).trim() : '';

      if (!isValidExpoPushTokenFormat(expoPushToken)) {
        throw new Error('Invalid Expo push token received from device.');
      }

      const sessionKey = `${verifiedUser.id}:${expoPushToken}`;
      const cached = await getCachedPushRegistration();
      const backendHasToken = (verifiedUser.pushTokenCount ?? 0) > 0;

      if (
        !forceSync &&
        (lastRegisteredSessionKey === sessionKey ||
          (cached?.userId === String(verifiedUser.id) && cached?.token === expoPushToken && backendHasToken))
      ) {
        lastRegisteredSessionKey = sessionKey;
        return { status: 'already_registered', token: expoPushToken };
      }

      if (!isCitizenUser(verifiedUser)) {
        return { status: 'skipped', reason: 'non_citizen_role', token: null };
      }

      await api.patch('/auth/me/preferences', { expoPushToken });

      lastRegisteredSessionKey = sessionKey;
      await setStoredToken(
        PUSH_TOKEN_STORAGE_KEY,
        JSON.stringify({
          userId: String(verifiedUser.id),
          token: expoPushToken,
          updatedAt: Date.now()
        })
      );

      return { status: 'registered', token: expoPushToken };
    } catch (error) {
      return classifyPushError(error);
    } finally {
      if (inFlightUserId === targetUserId) {
        inFlightPromise = null;
        inFlightUserId = null;
      }
    }
  };

  inFlightUserId = targetUserId;
  inFlightPromise = run();
  return inFlightPromise;
}

/**
 * Subscribe cleanly to foreground notification arrivals and OS notification taps.
 */
export function subscribeToNotificationEvents({ onReceive, onRespond }) {
  if (Platform.OS === 'web') return () => {};

  const receiveSub =
    typeof Notifications?.addNotificationReceivedListener === 'function'
      ? Notifications.addNotificationReceivedListener((notification) => {
          onReceive?.(notification);
        })
      : null;

  const responseSub =
    typeof Notifications?.addNotificationResponseReceivedListener === 'function'
      ? Notifications.addNotificationResponseReceivedListener((response) => {
          onRespond?.(response);
        })
      : null;

  if (typeof Notifications?.getLastNotificationResponseAsync === 'function') {
    Notifications.getLastNotificationResponseAsync()
      .then((initialResponse) => {
        if (initialResponse) onRespond?.(initialResponse);
      })
      .catch(() => {});
  }

  return () => {
    receiveSub?.remove?.();
    responseSub?.remove?.();
  };
}
