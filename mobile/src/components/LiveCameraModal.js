import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';
import { captureVerifiedLocationAndIntegrity } from '../utils/deviceIntegrity';

export function LiveCameraModal({ visible, onClose, onCapture, title = 'Capture Live Evidence' }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [capturing, setCapturing] = useState(false);
  const [facing, setFacing] = useState('back');
  const [mountError, setMountError] = useState('');
  const cameraRef = useRef(null);

  const handleTakePhoto = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const [photo, locationPayload] = await Promise.all([
        cameraRef.current.takePictureAsync({ quality: 0.72, skipProcessing: false }),
        captureVerifiedLocationAndIntegrity()
      ]);

      if (locationPayload.deviceIntegrity.isMockLocation) {
        showAlert(
          'Mock Location Signal Detected',
          'Your device reported a simulated/mock GPS location. Submission may be blocked or flagged for review.'
        );
      }

      onCapture({
        uri: photo.uri,
        mimeType: 'image/jpeg',
        filename: `janvaani-${Date.now()}.jpg`,
        ...locationPayload
      });
      onClose();
    } catch (err) {
      showAlert('Capture Error', err.message || 'Unable to capture live photo and GPS coordinates.');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.iconBtn}>
            <Ionicons name="close" size={24} color="#FFF" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{title}</Text>
          <TouchableOpacity
            onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
            style={styles.iconBtn}
          >
            <Ionicons name="camera-reverse-outline" size={22} color="#FFF" />
          </TouchableOpacity>
        </View>

        {!permission?.granted ? (
          <View style={styles.permissionBox}>
            <Ionicons name="camera-outline" size={48} color={COLORS.primaryOrange} />
            <Text style={styles.permTitle}>Live Camera Permission Required</Text>
            <Text style={styles.permText}>
              JanVaani requires live camera capture with synchronized GPS coordinates to prevent tampered gallery uploads.
            </Text>
            <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
              <Text style={styles.permBtnText}>Grant Camera Access</Text>
            </TouchableOpacity>
          </View>
        ) : mountError ? (
          <View style={styles.permissionBox}>
            <Ionicons name="alert-circle-outline" size={48} color={COLORS.dangerText} />
            <Text style={styles.permTitle}>Camera Unavailable</Text>
            <Text style={styles.permText}>{mountError}</Text>
            <TouchableOpacity style={styles.permBtn} onPress={onClose}>
              <Text style={styles.permBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              facing={facing}
              onMountError={(e) => setMountError(e?.message || 'Unable to initialize device camera')}
            />
            <View style={styles.overlayBanner}>
              <Ionicons name="shield-checkmark" size={16} color={COLORS.successDot} />
              <Text style={styles.overlayText}>
                Live GPS & timestamp locked on capture. Disable mock GPS before shooting.
              </Text>
            </View>
            <View style={styles.controls}>
              <TouchableOpacity
                style={[styles.shutterOuter, capturing && { opacity: 0.6 }]}
                onPress={handleTakePhoto}
                disabled={capturing}
              >
                {capturing ? (
                  <ActivityIndicator color={COLORS.primaryBlack} />
                ) : (
                  <View style={styles.shutterInner} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, maxHeight: '100%', overflow: 'hidden', backgroundColor: '#000' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.darkSurface
  },
  headerTitle: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  iconBtn: { padding: 8 },
  cameraWrap: { flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' },
  camera: { flex: 1, width: '100%', height: '100%' },
  overlayBanner: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(20, 30, 43, 0.85)',
    borderRadius: RADIUS.md,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  overlayText: { color: '#FFF', fontSize: 12, flex: 1 },
  controls: {
    position: 'absolute',
    bottom: 32,
    left: 0,
    right: 0,
    alignItems: 'center'
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#FFF',
    borderWidth: 4,
    borderColor: COLORS.primaryOrange,
    alignItems: 'center',
    justifyContent: 'center'
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: COLORS.primaryOrange
  },
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    backgroundColor: COLORS.darkSurface
  },
  permTitle: { color: '#FFF', fontSize: 18, fontWeight: '700', marginTop: 14, textAlign: 'center' },
  permText: { color: '#CBD5E1', fontSize: 14, marginTop: 8, textAlign: 'center', lineHeight: 20 },
  permBtn: {
    marginTop: 20,
    backgroundColor: COLORS.primaryOrange,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: RADIUS.pill
  },
  permBtnText: { color: '#000', fontWeight: '700', fontSize: 15 }
});
