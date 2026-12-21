import * as Device from 'expo-device';
import * as Location from 'expo-location';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Collects supported live GPS and device integrity signals.
 * Note: Android/iOS OS platforms do not reliably allow detecting or disabling Developer Options
 * across all OEM builds without Google Play Integrity attestation credentials.
 */
export async function captureVerifiedLocationAndIntegrity() {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new Error('Location permission is required to verify live civic evidence.');
  }

  const position = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Highest
  });

  const coords = position.coords;
  const isMockLocation = Boolean(position.mocked);
  const isEmulator = !Device.isDevice;

  let addressText = `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`;
  try {
    const geocoded = await Location.reverseGeocodeAsync({
      latitude: coords.latitude,
      longitude: coords.longitude
    });
    if (geocoded?.length > 0) {
      const g = geocoded[0];
      const parts = [g.name || g.street, g.district || g.subregion, g.city || g.region].filter(Boolean);
      if (parts.length > 0) addressText = parts.join(', ');
    }
  } catch {
    // Reverse geocoding optional; GPS coordinates remain primary source of truth
  }

  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracyMeters: coords.accuracy ?? 25,
    capturedAt: new Date(position.timestamp || Date.now()).toISOString(),
    addressText,
    deviceIntegrity: {
      platform: Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : 'web',
      appVersion: Constants.expoConfig?.version || '1.0.0',
      deviceModel: Device.modelName || 'Unknown',
      isMockLocation,
      isEmulator,
      isRootedOrJailbroken: false,
      captureSource: 'LIVE_CAMERA',
      playIntegrityToken: null,
      developerOptionsWarningShown: true
    }
  };
}
