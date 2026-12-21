import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LiveCameraModal } from '../components/LiveCameraModal';
import { PrimaryButton } from '../components/PrimaryButton';
import { COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';
import { uploadMultipart } from '../utils/formDataUpload';

export function ResolutionRejectionScreen({ route, navigation }) {
  const { issue } = route.params;
  const queryClient = useQueryClient();
  const [capture, setCapture] = useState(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmitRejection = async () => {
    if (!capture) {
      showAlert('Live Photo Required', 'Capture fresh live photo evidence at the site to reject resolution.');
      return;
    }
    if (reason.trim().length < 10) {
      showAlert('Reason Required', 'Please explain why the issue remains unresolved (min 10 chars).');
      return;
    }

    setSubmitting(true);
    try {
      await uploadMultipart(
        `/issues/${issue.id}/verify`,
        {
          decision: 'REJECT',
          rejectionReason: reason.trim(),
          lat: String(capture.latitude),
          lng: String(capture.longitude),
          capturedAt: capture.capturedAt,
          accuracyMeters: String(capture.accuracyMeters || 20),
          deviceIntegrity: capture.deviceIntegrity
        },
        capture
      );

      queryClient.invalidateQueries({ queryKey: ['issue-detail', issue.id] });
      queryClient.invalidateQueries({ queryKey: ['my-issues'] });
      showAlert(
        'Dispute Submitted',
        'Ward, Block, Nagar Palika Head, and Super Admin have been notified immediately.'
      );
      navigation.pop(2);
    } catch (err) {
      showAlert('Rejection Error', err.response?.data?.message || err.message || 'Unable to submit rejection evidence.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.eyebrow}>DISPUTE & REOPEN</Text>
        <Text style={styles.title}>Reject resolution</Text>
        <Text style={styles.subtitle}>
          Capture fresh photographic evidence at the location to reopen #{issue.issueCode} and escalate for review.
        </Text>

        <TouchableOpacity style={styles.photoCard} onPress={() => setCameraOpen(true)}>
          {capture ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Image source={{ uri: capture.uri }} style={styles.thumb} />
              <View style={{ flex: 1 }}>
                <Text style={styles.photoTitle}>Live rejection evidence captured</Text>
                <Text style={styles.photoSub}>{capture.addressText}</Text>
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={styles.iconBox}>
                <Ionicons name="camera" size={20} color={COLORS.dangerText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.photoTitle}>Capture live on-site evidence</Text>
                <Text style={styles.photoSub}>Required to prevent false disputes</Text>
              </View>
            </View>
          )}
        </TouchableOpacity>

        <Text style={styles.label}>Why is the issue still unresolved?</Text>
        <TextInput
          style={styles.textArea}
          multiline
          numberOfLines={4}
          placeholder="Explain what remains broken or incomplete..."
          value={reason}
          onChangeText={setReason}
        />

        <PrimaryButton
          title="Submit Rejection & Reopen Issue"
          onPress={handleSubmitRejection}
          loading={submitting}
          style={{ marginTop: 18 }}
        />
      </ScrollView>
      </KeyboardAvoidingView>

      <LiveCameraModal
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(data) => setCapture(data)}
        title="Capture Rejection Evidence"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.dangerText, letterSpacing: 1 },
  title: { fontSize: 25, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  subtitle: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, marginBottom: 16 },
  photoCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 14,
    marginBottom: 16
  },
  thumb: { width: 54, height: 54, borderRadius: RADIUS.md },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center'
  },
  photoTitle: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  photoSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, marginBottom: 8 },
  textArea: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
    minHeight: 100,
    textAlignVertical: 'top'
  }
});
