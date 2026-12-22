import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { PrimaryButton } from '../components/PrimaryButton';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function IssueShareScreen({ route, navigation }) {
  const { issue } = route.params;
  const queryClient = useQueryClient();
  const [shareMeta, setShareMeta] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const ensureShareMeta = async () => {
    if (shareMeta) return shareMeta;
    const res = await api.post(`/issues/${issue.id}/share`);
    setShareMeta(res.data.data);
    queryClient.invalidateQueries({ queryKey: ['social-feed'] });
    queryClient.invalidateQueries({ queryKey: ['issue-detail', issue.id] });
    return res.data.data;
  };

  const handleNativeShare = async () => {
    setFeedback(null);
    try {
      const meta = await ensureShareMeta();
      await Share.share({
        title: `[JanVaani ${issue.issueCode}] ${issue.title}`,
        message: `${issue.title}\n\n${issue.description || ''}\n\n${meta.shareText}\nTrack status: ${meta.shareUrl}`,
        url: meta.shareUrl
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Share unavailable on this platform.' });
      showAlert('Share Error', err.message);
    }
  };

  const handleCopyLink = async () => {
    setFeedback(null);
    try {
      const meta = await ensureShareMeta();
      await Clipboard.setStringAsync(meta.shareUrl);
      setFeedback({ type: 'success', text: `Link copied: ${meta.shareUrl}` });
      showAlert('Link Copied', 'Canonical JanVaani issue link copied to clipboard.');
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Unable to copy link.' });
      showAlert('Copy Error', err.message);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Share Civic Issue</Text>
      </View>

      <View style={styles.content}>
        <View style={[styles.previewCard, SHADOWS.card]}>
          <Text style={styles.code}>#{issue.issueCode} • ANONYMIZED REPORT</Text>
          <Text style={styles.issueTitle}>{issue.title}</Text>
          <Text style={styles.meta}>
            {issue.addressText || issue.ward?.name} • {issue.hypeCount} Hypes • {issue.status}
          </Text>
          <View style={styles.privacyNote}>
            <Ionicons name="shield-checkmark" size={14} color={COLORS.brandGreen} />
            <Text style={styles.privacyText}>Reporter identity stays protected as JanVaani User</Text>
          </View>
        </View>

        <PrimaryButton title="Share via Native Apps" onPress={handleNativeShare} />
        <PrimaryButton
          title="Copy Issue Link"
          variant="outline"
          onPress={handleCopyLink}
          style={{ marginTop: 12 }}
        />

        {feedback ? (
          <View
            style={[
              styles.feedbackBox,
              feedback.type === 'error' ? styles.feedbackError : styles.feedbackSuccess
            ]}
          >
            <Text style={styles.feedbackText}>{feedback.text}</Text>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.textPrimary },
  content: { padding: 18 },
  previewCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 20
  },
  code: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen },
  issueTitle: { fontSize: 18, fontWeight: '800', color: COLORS.textPrimary, marginTop: 6 },
  meta: { fontSize: 13, color: COLORS.textSecondary, marginTop: 6 },
  privacyNote: {
    marginTop: 14,
    backgroundColor: COLORS.mintSurface,
    padding: 10,
    borderRadius: RADIUS.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  privacyText: { fontSize: 12, color: COLORS.brandGreenDark, fontWeight: '600' },
  feedbackBox: { marginTop: 14, borderRadius: RADIUS.md, padding: 10, borderWidth: 1 },
  feedbackSuccess: { backgroundColor: COLORS.mintSurface, borderColor: '#A7F3D0' },
  feedbackError: { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5' },
  feedbackText: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary }
});
