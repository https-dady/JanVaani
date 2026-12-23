import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LiveCameraModal } from '../components/LiveCameraModal';
import { PrimaryButton } from '../components/PrimaryButton';
import { CATEGORIES, COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';
import { captureVerifiedLocationAndIntegrity } from '../utils/deviceIntegrity';
import { uploadMultipart } from '../utils/formDataUpload';
import { pickGalleryImageEvidence } from '../utils/galleryPicker';

export function ReportIssueScreen({ navigation, route }) {
  const [category, setCategory] = useState('ROAD_POTHOLE');
  const [severity, setSeverity] = useState('HIGH');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [capture, setCapture] = useState(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [reportAnonymously, setReportAnonymously] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (route?.params?.resetAt) {
      setTitle('');
      setDescription('');
      setCapture(null);
      setCategory('ROAD_POTHOLE');
      setSeverity('HIGH');
    }
  }, [route?.params?.resetAt]);

  const handleRefreshLocation = async () => {
    try {
      const loc = await captureVerifiedLocationAndIntegrity();
      setCapture((prev) =>
        prev
          ? {
              ...prev,
              latitude: loc.latitude,
              longitude: loc.longitude,
              accuracyMeters: loc.accuracyMeters,
              addressText: loc.addressText
            }
          : null
      );
      showAlert('GPS Updated', `Location refreshed: ${loc.addressText}`);
    } catch (err) {
      showAlert('Location Error', err.message);
    }
  };

  const handleSubmitForAIReview = async () => {
    if (!capture) {
      showAlert('Live Photo Required', 'Capture a live camera photo at the issue location before continuing.');
      return;
    }
    if (description.trim().length < 20) {
      showAlert('Description Too Short', 'Please describe the problem in at least 20 characters.');
      return;
    }

    const derivedTitle =
      title.trim() ||
      `${CATEGORIES.find((c) => c.code === category)?.label || 'Civic'} issue near ${capture.addressText.split(',')[0]}`;

    setSubmitting(true);
    try {
      const resData = await uploadMultipart(
        '/issues/precheck',
        {
          category,
          evidenceSource: capture.evidenceSource || 'LIVE_CAMERA',
          lat: String(capture.latitude),
          lng: String(capture.longitude),
          captureLat: String(capture.latitude),
          captureLng: String(capture.longitude),
          capturedAt: capture.capturedAt,
          accuracyMeters: String(capture.accuracyMeters || 20),
          deviceIntegrity: capture.deviceIntegrity
        },
        capture
      );

      navigation.navigate('AIReview', {
        draft: {
          title: derivedTitle,
          description: description.trim(),
          category,
          severity,
          reportAnonymously,
          capture
        },
        precheck: resData.data
      });
    } catch (err) {
      const code = err.response?.data?.code;
      if (code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_TEMP_RESTRICTED') {
        showAlert('Reporting Restricted', err.response?.data?.message || 'Check Account Security for strikes & appeals.');
        navigation.navigate('AccountSecurity');
        return;
      }
      showAlert(
        'AI Precheck Error',
        err.response?.data?.message || err.message || 'Unable to verify captured evidence. Try recapturing on site.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.eyebrow}>NEW REPORT</Text>
          <Text style={styles.title}>Report an issue</Text>
          <Text style={styles.subtitle}>Add live evidence below so the right municipal ward team can act.</Text>

          <Text style={styles.label}>Category (All 10 Civic Categories)</Text>
          <View style={styles.categoryGrid}>
            {CATEGORIES.map((cat) => {
            const active = category === cat.code;
            return (
              <TouchableOpacity
                key={cat.code}
                style={[styles.catChip, active && styles.catChipActive]}
                onPress={() => setCategory(cat.code)}
              >
                <Ionicons
                  name={cat.icon}
                  size={15}
                  color={active ? COLORS.brandGreen : COLORS.textSecondary}
                />
                <Text style={[styles.catText, active && styles.catTextActive]}>{cat.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.label}>Severity</Text>
        <View style={styles.sevRow}>
          {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((sev) => (
            <TouchableOpacity
              key={sev}
              style={[styles.sevChip, severity === sev && styles.sevChipActive]}
              onPress={() => setSeverity(sev)}
            >
              <Text style={[styles.sevText, severity === sev && { color: COLORS.brandGreenDark }]}>{sev}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Photo evidence (Live Camera Recommended)</Text>
        <TouchableOpacity style={styles.photoCard} onPress={() => setCameraOpen(true)}>
          {capture ? (
            <View style={styles.capturedRow}>
              <Image source={{ uri: capture.uri }} style={styles.thumb} />
              <View style={{ flex: 1 }}>
                <Text style={styles.photoTitle}>
                  {capture.evidenceSource === 'GALLERY' ? 'Gallery photo attached' : 'Live photo captured'}
                </Text>
                <Text style={styles.photoSub}>
                  {capture.evidenceSource === 'GALLERY' ? 'Source: GALLERY' : 'Source: LIVE CAMERA'} • GPS ({capture.latitude.toFixed(4)}, {capture.longitude.toFixed(4)})
                </Text>
              </View>
              <Text style={styles.changeLink}>Retake</Text>
            </View>
          ) : (
            <View style={styles.capturedRow}>
              <View style={styles.photoIcon}>
                <Ionicons name="camera" size={20} color={COLORS.brandGreen} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.photoTitle}>Tap to capture live photo</Text>
                <Text style={styles.photoSub}>Highest verification trust with GPS lock</Text>
              </View>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          testID="gallery-upload-btn"
          style={[styles.photoCard, { marginTop: 8, backgroundColor: '#FAF8F3' }]}
          onPress={async () => {
            const picked = await pickGalleryImageEvidence();
            if (picked) setCapture(picked);
          }}
        >
          <View style={styles.capturedRow}>
            <Ionicons name="images-outline" size={18} color={COLORS.textSecondary} />
            <Text style={styles.photoSub}>
              Or choose previously captured photo from gallery (lower trust, checked for reuse & consistency)
            </Text>
          </View>
        </TouchableOpacity>

        <Text style={styles.label}>Location</Text>
        <View style={styles.locationCard}>
          <View style={styles.photoIcon}>
            <Ionicons name="location" size={18} color={COLORS.brandGreen} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.photoTitle} numberOfLines={1}>
              {capture?.addressText || 'Detected when you take the live photo'}
            </Text>
            <Text style={styles.photoSub}>Live GPS location</Text>
          </View>
          {capture ? (
            <TouchableOpacity onPress={handleRefreshLocation}>
              <Text style={styles.changeLink}>Refresh</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <Text style={styles.label}>Issue title (optional)</Text>
        <TextInput
          style={styles.titleInput}
          placeholder="e.g. Deep pothole near Engineering Annex"
          placeholderTextColor={COLORS.textMuted}
          value={title}
          onChangeText={setTitle}
        />

        <View style={styles.descHeader}>
          <Text style={styles.label}>Description</Text>
          <Text style={styles.minChars}>Min 20 chars ({description.trim().length})</Text>
        </View>
        <TextInput
          style={styles.textArea}
          multiline
          numberOfLines={4}
          placeholder="Describe the exact civic problem and safety hazard..."
          placeholderTextColor={COLORS.textMuted}
          value={description}
          onChangeText={setDescription}
        />

        <View style={styles.anonCard}>
          <View style={styles.photoIcon}>
            <Ionicons name="lock-closed" size={17} color={COLORS.brandGreen} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.photoTitle}>Report anonymously</Text>
            <Text style={styles.photoSub}>Published publicly & to authorities as JanVaani User</Text>
          </View>
          <Switch
            value={reportAnonymously}
            onValueChange={setReportAnonymously}
            trackColor={{ false: '#D1D5DB', true: COLORS.brandGreen }}
            thumbColor="#FFF"
          />
        </View>

        <PrimaryButton
          title="+ Submit for AI review"
          onPress={handleSubmitForAIReview}
          loading={submitting}
          style={{ marginTop: 18 }}
        />
        <Text style={styles.footerNote}>
          AI verifies category, checks nearby duplicates, and routes your report to the right Ward Authority.
        </Text>
      </ScrollView>
      </KeyboardAvoidingView>

      <LiveCameraModal
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(data) => setCapture({ ...data, evidenceSource: 'LIVE_CAMERA' })}
        title="Capture Issue Evidence"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 34 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  subtitle: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, marginTop: 12, marginBottom: 8 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catChip: {
    width: '31.5%',
    backgroundColor: '#FFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 10,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5
  },
  catChipActive: { backgroundColor: COLORS.mintSurface, borderColor: COLORS.brandGreen },
  catText: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  catTextActive: { color: COLORS.brandGreenDark, fontWeight: '700' },
  sevRow: { flexDirection: 'row', gap: 8 },
  sevChip: {
    flex: 1,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADIUS.md,
    paddingVertical: 8,
    alignItems: 'center'
  },
  sevChipActive: { backgroundColor: COLORS.mintSurface, borderColor: COLORS.brandGreen },
  sevText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  photoCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12
  },
  capturedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 52, height: 52, borderRadius: RADIUS.md },
  photoIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.mintSurface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  photoTitle: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  photoSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  changeLink: { color: COLORS.brandGreen, fontWeight: '700', fontSize: 13 },
  locationCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  titleInput: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 14,
    height: 46,
    fontSize: 14,
    color: COLORS.textPrimary
  },
  descHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  minChars: { fontSize: 11, color: COLORS.textMuted, marginTop: 12 },
  textArea: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
    minHeight: 96,
    textAlignVertical: 'top',
    fontSize: 14,
    color: COLORS.textPrimary
  },
  anonCard: {
    marginTop: 14,
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  footerNote: { fontSize: 11, color: COLORS.textMuted, textAlign: 'center', marginTop: 10 }
});
