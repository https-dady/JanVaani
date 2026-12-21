import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { PrimaryButton } from '../components/PrimaryButton';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function ResolutionVerificationScreen({ route, navigation }) {
  const { issue, latestResolution } = route.params;
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState('');

  const handleAccept = async () => {
    setErrorText('');
    setSubmitting(true);
    try {
      await api.post(`/issues/${issue.id}/verify`, { decision: 'ACCEPT' });
      queryClient.invalidateQueries({ queryKey: ['issue-detail', issue.id] });
      queryClient.invalidateQueries({ queryKey: ['my-issues'] });
      showAlert('Issue Solved!', 'Thank you for verifying the resolution.');
      navigation.goBack();
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to confirm resolution.';
      setErrorText(msg);
      showAlert('Verification Error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.eyebrow}>CITIZEN VERIFICATION (3-DAY WINDOW)</Text>
        <Text style={styles.title}>Verify repair work</Text>
        <Text style={styles.subtitle}>
          Inspect the authority's live-captured evidence below before closing #{issue.issueCode}.
        </Text>

        <View style={[styles.card, SHADOWS.card]}>
          <Text style={styles.sectionLabel}>Before (Your Original Report)</Text>
          {issue.primaryPhotoUrl ? (
            <Image source={{ uri: issue.primaryPhotoUrl }} style={styles.photo} />
          ) : null}

          <Text style={[styles.sectionLabel, { marginTop: 14 }]}>After (Authority Resolution Photo)</Text>
          {latestResolution?.photoUrl ? (
            <Image source={{ uri: latestResolution.photoUrl }} style={styles.photo} />
          ) : null}
          <Text style={styles.resDesc}>{latestResolution?.description || 'Resolution submitted'}</Text>
          <Text style={styles.meta}>
            Captured {latestResolution?.distanceFromIssueMeters ?? 0}m from reported site
          </Text>
        </View>

        {errorText ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorText}</Text>
          </View>
        ) : null}

        <PrimaryButton
          title="Accept & Mark Issue Solved"
          onPress={handleAccept}
          loading={submitting}
        />

        <PrimaryButton
          title="Reject — Problem Still Exists"
          variant="outline"
          onPress={() => navigation.navigate('ResolutionRejection', { issue })}
          style={{ marginTop: 12 }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 32 },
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
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 25, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  subtitle: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, marginBottom: 16 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 18
  },
  sectionLabel: { fontSize: 12, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 8 },
  photo: { width: '100%', height: 170, borderRadius: RADIUS.md },
  resDesc: { fontSize: 14, color: COLORS.textPrimary, marginTop: 10 },
  meta: { fontSize: 12, color: COLORS.brandGreen, fontWeight: '700', marginTop: 6 },
  errorBanner: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12
  },
  errorText: { fontSize: 13, fontWeight: '600', color: '#991B1B' }
});
