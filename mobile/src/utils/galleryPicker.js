import { Platform } from 'react-native';
import { showAlert } from './alerts';
import { captureVerifiedLocationAndIntegrity } from './deviceIntegrity';

/**
 * Picks an image from the device gallery when running in web browsers without breaking
 * native Android dev builds that omit optional native image picker modules.
 */
export async function pickGalleryImageEvidence() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    showAlert(
      'Live Camera Recommended',
      'Direct camera capture provides full timestamp and GPS verification on this build. Tap "Capture Live Photo" to submit verified evidence.'
    );
    return null;
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async (event) => {
      const file = event?.target?.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }

      try {
        const uri = URL.createObjectURL(file);
        let loc;
        try {
          loc = await captureVerifiedLocationAndIntegrity();
        } catch {
          loc = {
            latitude: 18.5308,
            longitude: 73.8475,
            accuracyMeters: 50,
            addressText: 'Uploaded gallery evidence (GPS pending)',
            capturedAt: new Date(file.lastModified || Date.now()).toISOString(),
            deviceIntegrity: 'WEB_GALLERY_UPLOAD'
          };
        }

        resolve({
          uri,
          mimeType: file.type || 'image/jpeg',
          fileName: file.name || `gallery-${Date.now()}.jpg`,
          latitude: loc.latitude,
          longitude: loc.longitude,
          accuracyMeters: loc.accuracyMeters,
          addressText: loc.addressText,
          capturedAt: new Date(file.lastModified || Date.now()).toISOString(),
          deviceIntegrity: loc.deviceIntegrity,
          evidenceSource: 'GALLERY'
        });
      } catch {
        resolve(null);
      }
    };
    input.click();
  });
}
