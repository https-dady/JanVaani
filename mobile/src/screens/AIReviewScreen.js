import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { PrimaryButton } from '../components/PrimaryButton';
import { StatusPill } from '../components/StatusPill';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';
import { uploadMultipart } from '../utils/formDataUpload';

export function AIReviewScreen({ route, navigation }) {
  const { draft, precheck } = route.params;
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [submittedIssue, setSubmittedIssue] = useState(null);

  const duplicateCandidates = precheck?.duplicateCheck?.candidates || [];
  const hasDuplicates = duplicateCandidates.length > 0 && !submittedIssue;
  const topCandidate = duplicateCandidates[0];

  const handleHypeExisting = async (issueId) => {
    setSubmitting(true);
    try {
      await api.post(`/issues/${issueId}/hype`);
      queryClient.invalidateQueries({ queryKey: ['home-trending'] });
      queryClient.invalidateQueries({ queryKey: ['home-nearby'] });
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
      queryClient.invalidateQueries({ queryKey: ['map-bbox'] });
      showAlert('Supported!', 'Your Hype has been added to the existing civic report.');
      navigation.replace('IssueDetails', { issueId });
    } catch (err) {
      showAlert('Error', err.response?.data?.message || 'Could not hype issue.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSubmit = async () => {
    setSubmitting(true);
    try {
      const resData = await uploadMultipart(
        '/issues',
        {
          title: draft.title,
          description: draft.description,
          category: draft.category,
          severity: draft.severity,
          evidenceSource: draft.capture.evidenceSource || 'LIVE_CAMERA',
          lat: String(draft.capture.latitude),
          lng: String(draft.capture.longitude),
          captureLat: String(draft.capture.latitude),
          captureLng: String(draft.capture.longitude),
          capturedAt: draft.capture.capturedAt,
          accuracyMeters: String(draft.capture.accuracyMeters || 20),
          addressText: draft.capture.addressText || '',
          reportAnonymously: String(draft.reportAnonymously),
          confirmedNotDuplicate: 'true',
          deviceIntegrity: draft.capture.deviceIntegrity
        },
        draft.capture
      );

      setSubmittedIssue(resData.data.issue);
      queryClient.invalidateQueries({ queryKey: ['my-issues'] });
      queryClient.invalidateQueries({ queryKey: ['home-nearby'] });
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
      queryClient.invalidateQueries({ queryKey: ['map-bbox'] });
    } catch (err) {
      const code = err.response?.data?.code;
      if (code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_TEMP_RESTRICTED') {
        showAlert('Submission Blocked', err.response?.data?.message || 'Account is currently restricted.');
        navigation.navigate('AccountSecurity');
        return;
      }
      showAlert('Submission Failed', err.response?.data?.message || err.message || 'Unable to submit issue.');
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

        {/* AI Status Banner */}
        <View style={styles.aiHero}>
          <View style={styles.aiIconBox}>
            <Ionicons name="sparkles" size={20} color="#FFF" />
          </View>
          <Text style={styles.aiEyebrow}>
            {hasDuplicates ? 'POTENTIAL DUPLICATE DETECTED' : 'AI CHECK COMPLETE'}
          </Text>
          <Text style={styles.aiTitle}>
            {submittedIssue
              ? 'Report submitted'
              : hasDuplicates
                ? 'Similar issue found nearby'
                : 'Ready for review'}
          </Text>
          <Text style={styles.aiSub}>
            {hasDuplicates
              ? 'We found a similar issue near your location. Is this the same problem?'
              : 'Your report passed initial camera, GPS, and AI verification checks and is ready for municipal routing.'}
          </Text>
        </View>

        {hasDuplicates && topCandidate ? (
          <View style={[styles.card, SHADOWS.card]}>
            {topCandidate.photoUrl ? (
              <Image source={{ uri: topCandidate.photoUrl }} style={styles.dupPhoto} />
            ) : null}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.dupCode}>{topCandidate.issueCode}</Text>
              <StatusPill status={topCandidate.status} />
            </View>
            <Text style={styles.dupTitle}>{topCandidate.title}</Text>
            <Text style={styles.dupMeta}>
              {topCandidate.distanceMeters} m away • {topCandidate.category} • ↑ {topCandidate.hypeCount} Hypes
            </Text>

            <View style={{ gap: 10, marginTop: 14 }}>
              <PrimaryButton
                title={`↑ Hype Existing Issue (${topCandidate.hypeCount})`}
                onPress={() => handleHypeExisting(topCandidate.issueId)}
                loading={submitting}
              />
              <PrimaryButton
                title="View Existing Issue"
                variant="outline"
                onPress={() => navigation.navigate('IssueDetails', { issueId: topCandidate.issueId })}
              />
              <PrimaryButton
                title="Continue With New Report"
                variant="dark"
                onPress={handleConfirmSubmit}
                loading={submitting}
              />
            </View>
          </View>
        ) : (
          <>
            <View style={[styles.card, SHADOWS.card]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <Text style={[styles.cardHeading, { marginBottom: 0 }]}>Verification summary</Text>
                <View style={{ backgroundColor: draft.capture.evidenceSource === 'GALLERY' ? '#FEF3C7' : '#E5F5ED', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: draft.capture.evidenceSource === 'GALLERY' ? '#92400E' : '#0E7A5F' }}>
                    {draft.capture.evidenceSource === 'GALLERY' ? 'GALLERY UPLOAD' : 'LIVE CAMERA'}
                  </Text>
                </View>
              </View>
              {precheck?.evidenceVerification?.shouldHoldForModeration ? (
                <View style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 12 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400E' }}>Flagged for Moderator Review</Text>
                  <Text style={{ fontSize: 11, color: '#78350F', marginTop: 2 }}>
                    {(precheck.evidenceVerification.reasons || []).join(', ') || 'Photo requires verification'} — will be queued for human review (no automatic strike from AI alone).
                  </Text>
                </View>
              ) : precheck?.evidenceVerification?.needsSoftModerationQueue ? (
                <View style={{ backgroundColor: '#F0F9FF', borderColor: '#BAE6FD', borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 12 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#0369A1' }}>
                    AI confidence was uncertain — report will still be published and reviewed for quality.
                  </Text>
                </View>
              ) : null}
              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={18} color={COLORS.brandGreen} />
                <View>
                  <Text style={styles.checkTitle}>Category matched</Text>
                  <Text style={styles.checkSub}>
                    {precheck?.mlAnalysis?.available
                      ? `CLIP predicted: ${precheck.mlAnalysis.predictedCategory} (${Math.round((precheck.mlAnalysis.confidence || 0) * 100)}%)`
                      : `Selected category: ${draft.category}`}
                  </Text>
                </View>
              </View>
              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={18} color={COLORS.brandGreen} />
                <View>
                  <Text style={styles.checkTitle}>Duplicate check</Text>
                  <Text style={styles.checkSub}>
                    {duplicateCandidates.length > 0 ? 'Confirmed as distinct new issue' : 'No matching issue found'}
                  </Text>
                </View>
              </View>
              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={18} color={COLORS.brandGreen} />
                <View>
                  <Text style={styles.checkTitle}>Location & integrity checked</Text>
                  <Text style={styles.checkSub}>{draft.capture.addressText}</Text>
                </View>
              </View>
            </View>

            <View style={[styles.card, SHADOWS.card]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.dupCode}>
                  REPORT #{submittedIssue?.issueCode || 'NEW-DRAFT'}
                </Text>
                <StatusPill status={submittedIssue?.status || 'REPORTED'} />
              </View>
              <Text style={styles.dupTitle}>{submittedIssue?.title || draft.title}</Text>
              <Text style={styles.checkSub}>Your personal identity is masked as JanVaani User.</Text>
            </View>

            {submittedIssue ? (
              <>
                <PrimaryButton
                  title="→ Track in My issues"
                  onPress={() =>
                    navigation.navigate('MainTabs', {
                      screen: 'MyIssues',
                      params: { refreshAt: Date.now() }
                    })
                  }
                  style={{ marginTop: 14 }}
                />
                <PrimaryButton
                  title="Report Another Issue"
                  variant="outline"
                  onPress={() =>
                    navigation.navigate('MainTabs', {
                      screen: 'Report',
                      params: { resetAt: Date.now() }
                    })
                  }
                  style={{ marginTop: 10 }}
                />
                <PrimaryButton
                  title="Back to Home"
                  variant="outline"
                  onPress={() => navigation.navigate('MainTabs', { screen: 'Home' })}
                  style={{ marginTop: 10 }}
                />
              </>
            ) : (
              <>
                <PrimaryButton
                  title="Confirm & Submit Report"
                  onPress={handleConfirmSubmit}
                  loading={submitting}
                  style={{ marginTop: 14 }}
                />
                <PrimaryButton
                  title="Edit Details"
                  variant="outline"
                  onPress={() => navigation.goBack()}
                  style={{ marginTop: 10 }}
                />
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 36 },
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
  aiHero: {
    backgroundColor: COLORS.mintSurface,
    borderRadius: RADIUS.xl,
    padding: 20,
    marginBottom: 16
  },
  aiIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  aiEyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  aiTitle: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  aiSub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 6, lineHeight: 19 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 14
  },
  cardHeading: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  checkTitle: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  checkSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  dupPhoto: { width: '100%', height: 150, borderRadius: RADIUS.md, marginBottom: 12 },
  dupCode: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 0.6 },
  dupTitle: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary, marginTop: 6 },
  dupMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 4 }
});
