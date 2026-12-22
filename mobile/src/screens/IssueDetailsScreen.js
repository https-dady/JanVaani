import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { FullScreenMediaModal } from '../components/FullScreenMediaModal';
import { PrimaryButton } from '../components/PrimaryButton';
import { SeverityBadge, StatusPill } from '../components/StatusPill';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';

function formatCountdown(targetDate) {
  if (!targetDate) return null;
  const diffMs = new Date(targetDate).getTime() - Date.now();
  if (diffMs <= 0) return 'SLA target passed';
  const hrs = Math.floor(diffMs / 3600000);
  const mins = Math.floor((diffMs % 3600000) / 60000);
  return `${hrs}h ${mins}m left`;
}

export function IssueDetailsScreen({ route, navigation }) {
  const { issueId } = route.params;
  const { socket } = useAuth();
  const queryClient = useQueryClient();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(0);
  const [mediaWidth, setMediaWidth] = useState(320);

  const detailQuery = useQuery({
    queryKey: ['issue-detail', issueId],
    queryFn: async () => {
      const res = await api.get(`/issues/${issueId}`);
      return res.data.data;
    }
  });

  useEffect(() => {
    if (!socket) return undefined;
    socket.emit('issue:subscribe', issueId);
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['issue-detail', issueId] });
    socket.on('issue:status_updated', refresh);
    socket.on('issue:hyped', refresh);
    socket.on('issue:commented', refresh);
    socket.on('issue:escalated', refresh);
    return () => {
      socket.emit('issue:unsubscribe', issueId);
      socket.off('issue:status_updated', refresh);
      socket.off('issue:hyped', refresh);
      socket.off('issue:commented', refresh);
      socket.off('issue:escalated', refresh);
    };
  }, [socket, issueId, queryClient]);

  const hypeMutation = useMutation({
    mutationFn: async (isHyped) => {
      if (isHyped) return api.delete(`/issues/${issueId}/hype`);
      return api.post(`/issues/${issueId}/hype`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['issue-detail', issueId] });
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
      queryClient.invalidateQueries({ queryKey: ['map-bbox'] });
    }
  });

  if (detailQuery.isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator color={COLORS.brandGreen} style={{ marginTop: 48 }} />
      </SafeAreaView>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={{ padding: 20 }}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <View style={[styles.card, { marginTop: 20, alignItems: 'center' }]}>
            <Ionicons name="cloud-offline-outline" size={32} color={COLORS.dangerText} />
            <Text style={[styles.title, { fontSize: 18, marginTop: 10, textAlign: 'center' }]}>
              Unable to load issue
            </Text>
            <Text style={[styles.description, { textAlign: 'center', color: COLORS.textSecondary }]}>
              {detailQuery.error?.response?.data?.message || 'Check your connection or permissions and try again.'}
            </Text>
            <PrimaryButton
              title="Retry"
              onPress={() => detailQuery.refetch()}
              style={{ marginTop: 14, width: '100%' }}
            />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const { issue, timeline, resolutions, escalations } = detailQuery.data;
  const mediaUrls =
    Array.isArray(issue.mediaUrls) && issue.mediaUrls.length
      ? issue.mediaUrls
      : issue.primaryPhotoUrl
        ? [issue.primaryPhotoUrl]
        : [];
  const countdown = formatCountdown(issue.slaDueAt);
  const canVerify = issue.isOwnReport && issue.status === 'PENDING_CITIZEN_VERIFICATION';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Issue details</Text>
          <TouchableOpacity
            style={[styles.hypePill, issue.isHypedByViewer && styles.hypePillActive]}
            onPress={() => hypeMutation.mutate(issue.isHypedByViewer)}
          >
            <Ionicons
              name="arrow-up"
              size={14}
              color={issue.isHypedByViewer ? '#FFF' : COLORS.textPrimary}
            />
            <Text style={[styles.hypeText, issue.isHypedByViewer && { color: '#FFF' }]}>
              {issue.hypeCount}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Main Summary Card */}
        <View style={[styles.card, SHADOWS.card]}>
          <View style={styles.badgeRow}>
            <StatusPill status={issue.status} />
            <SeverityBadge severity={issue.severity} />
          </View>
          <Text style={styles.title}>{issue.title}</Text>
          <View style={styles.locRow}>
            <Ionicons name="location-outline" size={14} color={COLORS.brandGreen} />
            <Text style={styles.locText}>
              {issue.addressText || issue.ward?.name || 'Local Ward'} • #{issue.issueCode}
            </Text>
          </View>
          <Text style={styles.description}>{issue.description}</Text>

          <View style={styles.reporterChip}>
            <Ionicons name="shield-checkmark-outline" size={14} color={COLORS.brandGreen} />
            <Text style={styles.reporterText}>
              Reporter: {issue.reporter?.displayName || 'JanVaani User'}
            </Text>
          </View>

          {mediaUrls.length > 0 ? (
            <View
              style={{ marginTop: 14 }}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0 && Math.abs(w - mediaWidth) > 2) setMediaWidth(w);
              }}
            >
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
                {mediaUrls.map((uri, idx) => (
                  <TouchableOpacity
                    key={`${uri}-${idx}`}
                    activeOpacity={0.92}
                    style={{ width: mediaWidth }}
                    onPress={() => {
                      setLightboxIdx(idx);
                      setLightboxOpen(true);
                    }}
                  >
                    <Image source={{ uri }} style={styles.photo} resizeMode="cover" />
                  </TouchableOpacity>
                ))}
              </ScrollView>
              {mediaUrls.length > 1 ? (
                <Text style={{ fontSize: 11, color: COLORS.textSecondary, marginTop: 6, fontWeight: '600' }}>
                  {mediaUrls.length} evidence photos • Swipe or tap to view full screen
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Action Banner for Citizen Verification */}
        {canVerify ? (
          <View style={styles.verifyAlert}>
            <Text style={styles.verifyTitle}>Resolution Verification Required</Text>
            <Text style={styles.verifySub}>
              Authority submitted repair evidence. Review and accept or reject before{' '}
              {issue.verificationDeadline ? new Date(issue.verificationDeadline).toLocaleDateString() : '3-day deadline'}.
            </Text>
            <PrimaryButton
              title="Verify Resolution Evidence"
              onPress={() =>
                navigation.navigate('ResolutionVerification', {
                  issue,
                  latestResolution: resolutions?.[0] || null
                })
              }
              style={{ marginTop: 12 }}
            />
          </View>
        ) : null}

        {/* Dark SLA / Next Step Card */}
        <View style={styles.slaCard}>
          <Text style={styles.slaEyebrow}>
            {issue.status === 'REPORTED' ? 'NEXT STEP' : 'RESOLUTION TARGET'}
          </Text>
          <Text style={styles.slaMain}>
            {issue.status === 'SOLVED'
              ? 'Verified & Closed'
              : issue.status === 'REPORTED'
                ? 'Authority review'
                : countdown || 'Active Assignment'}
          </Text>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width:
                    issue.status === 'SOLVED'
                      ? '100%'
                      : issue.status === 'PENDING_CITIZEN_VERIFICATION'
                        ? '85%'
                        : issue.status === 'IN_PROGRESS'
                          ? '60%'
                          : '25%'
                }
              ]}
            />
          </View>
          <Text style={styles.slaMeta}>
            {issue.department?.name || 'Civic Department'} • Escalation Level {issue.escalationLevel}
          </Text>
        </View>

        {/* Tracking Timeline Card */}
        <View style={[styles.card, SHADOWS.card]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Tracking timeline</Text>
            <TouchableOpacity
              onPress={() =>
                navigation.navigate('IssueTimeline', {
                  issue,
                  timeline,
                  escalations
                })
              }
            >
              <Text style={styles.linkText}>Full log</Text>
            </TouchableOpacity>
          </View>
          {timeline.slice(0, 4).map((step, idx) => (
            <View key={step.id || idx} style={styles.stepRow}>
              <View style={[styles.stepDot, idx === 0 && styles.stepDotActive]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.stepStatus}>{step.newStatus.replace(/_/g, ' ')}</Text>
                <Text style={styles.stepNote}>{step.publicNote}</Text>
                <Text style={styles.stepTime}>
                  {new Date(step.timestamp).toLocaleString()} • {step.changedByLabel}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {/* Social Actions */}
        <View style={styles.actionsGrid}>
          <TouchableOpacity
            style={styles.actionTile}
            onPress={() => navigation.navigate('IssueComments', { issueId: issue.id, issueTitle: issue.title })}
          >
            <Ionicons name="chatbubble-outline" size={18} color={COLORS.brandGreen} />
            <Text style={styles.actionLabel}>Comments ({issue.commentCount})</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionTile}
            onPress={() => navigation.navigate('IssueShare', { issue })}
          >
            <Ionicons name="share-social-outline" size={18} color={COLORS.brandGreen} />
            <Text style={styles.actionLabel}>Share ({issue.shareCount})</Text>
          </TouchableOpacity>
        </View>

        <PrimaryButton
          title="View on map"
          variant="outline"
          onPress={() =>
            navigation.navigate('MainTabs', {
              screen: 'Explore',
              params: { focusIssue: issue, focusedAt: Date.now() }
            })
          }
          style={{ marginTop: 10 }}
        />

        <FullScreenMediaModal
          visible={lightboxOpen}
          mediaUrls={mediaUrls}
          initialIndex={lightboxIdx}
          title={issue.title}
          issueCode={issue.issueCode}
          onClose={() => setLightboxOpen(false)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 32 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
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
  headerTitle: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary },
  hypePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7
  },
  hypePillActive: { backgroundColor: COLORS.brandGreen, borderColor: COLORS.brandGreen },
  hypeText: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 14
  },
  badgeRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  title: { fontSize: 21, fontWeight: '800', color: COLORS.textPrimary },
  locRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  locText: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' },
  description: { fontSize: 14, color: COLORS.textPrimary, lineHeight: 20, marginTop: 10 },
  reporterChip: {
    marginTop: 12,
    backgroundColor: COLORS.mintSurface,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start'
  },
  reporterText: { fontSize: 11, fontWeight: '700', color: COLORS.brandGreenDark },
  photo: { width: '100%', height: 190, borderRadius: RADIUS.md, marginTop: 14 },
  verifyAlert: {
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.xl,
    padding: 16,
    marginBottom: 14
  },
  verifyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.warningText },
  verifySub: { fontSize: 12, color: COLORS.textPrimary, marginTop: 4, lineHeight: 18 },
  slaCard: {
    backgroundColor: COLORS.darkSurface,
    borderRadius: RADIUS.xl,
    padding: 18,
    marginBottom: 14
  },
  slaEyebrow: { color: COLORS.accentYellow, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  slaMain: { color: '#FFF', fontSize: 22, fontWeight: '800', marginTop: 6 },
  progressTrack: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 3,
    marginTop: 12,
    overflow: 'hidden'
  },
  progressFill: { height: '100%', backgroundColor: COLORS.primaryOrange, borderRadius: 3 },
  slaMeta: { color: '#94A3B8', fontSize: 12, marginTop: 10 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  linkText: { fontSize: 12, fontWeight: '700', color: COLORS.brandGreen },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  stepDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#D1D5DB',
    marginTop: 4
  },
  stepDotActive: { backgroundColor: COLORS.brandGreen },
  stepStatus: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  stepNote: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  stepTime: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  actionsGrid: { flexDirection: 'row', gap: 10 },
  actionTile: {
    flex: 1,
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  actionLabel: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary }
});
