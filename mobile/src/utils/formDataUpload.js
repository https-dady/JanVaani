import { Platform } from 'react-native';
import { ACCESS_TOKEN_KEY, API_BASE_URL, getStoredToken } from '../api/client';

/**
 * Reliable cross-platform multipart upload for React Native (Android/iOS) and Expo Web.
 * Avoids Axios 1.x boundary stripping bugs on FormData.
 */
export async function uploadMultipart(endpointPath, fields = {}, fileObj = null) {
  const formData = new FormData();

  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) {
      formData.append(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
  }

  if (fileObj) {
    if (Platform.OS === 'web') {
      const resp = await fetch(fileObj.uri);
      const blob = await resp.blob();
      formData.append('photo', blob, fileObj.filename || 'capture.jpg');
    } else {
      formData.append('photo', {
        uri: fileObj.uri,
        name: fileObj.filename || 'capture.jpg',
        type: fileObj.mimeType || 'image/jpeg'
      });
    }
  }

  const token = await getStoredToken(ACCESS_TOKEN_KEY);
  const url = `${API_BASE_URL.replace(/\/$/, '')}${endpointPath}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: formData
  });

  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(json?.message || `Upload failed with status ${response.status}`);
    err.status = response.status;
    err.response = { status: response.status, data: json };
    throw err;
  }

  return json;
}
