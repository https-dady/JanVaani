import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { LiveCameraModal } from '../components/LiveCameraModal';
import { SeverityBadge, StatusPill } from '../components/StatusPill';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';
import { uploadMultipart } from '../utils/formDataUpload';

const FILTERS = ['ALL', 'REPORTED', 'IN_PROGRESS', 'ESCALATED', 'OVERDUE'];

export function AuthorityQueueScreen({ navigation }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('ALL');
  const [resolvingIssue, setResolvingIssue] = useState(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  const issuesQuery = useQuery({
    queryKey: ['authority-queue', user?.id],
    queryFn: async () => {
      const res = await api.get('/authority/issues', { params: { limit: 50 } });
      return res.data.data?.items || [];
    }
  });

  const statusMutation = useMutation({
    mutationFn: async ({ issueId, status, publicNote }) => {
      const res = await api.patch(`/issues/${issueId}/status`, { status, publicNote });
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['authority-queue'] });
      showAlert('Status Updated', 'Issue status updated and participants notified.');
    },
    onError: (err) => {
      showAlert('Update Failed', err.response?.data?.message || 'Unable to update issue status.');
    }
  });

  const items = issuesQuery.data || [];

  const filtered = useMemo(() => {
    const now = Date.now();
    return items.filter((iss) => {
      if (filter === 'ALL') return true;
      if (filter === 'OVERDUE') {
        const closed = ['SOLVED', 'RESOLUTION_SUBMITTED', 'PENDING_CITIZEN_VERIFICATION'].includes(iss.status);
        return Boolean(iss.slaBreachedAt) || (!closed && iss.slaDueAt && new Date(iss.slaDueAt).getTime() < now);
      }
      return iss.status === filter;
    });
  }, [items, filter]);

  const counts = useMemo(() => {
    const now = Date.now();
    const pending = items.filter((i) => ['REPORTED', 'SEEN_BY_AUTHORITY', 'REJECTED_REOPENED'].includes(i.status)).length;
    const overdue = items.filter((i) => {
      const closed = ['SOLVED', 'RESOLUTION_SUBMITTED', 'PENDING_CITIZEN_VERIFICATION'].includes(i.status);
      return Boolean(i.slaBreachedAt) || (!closed && i.slaDueAt && new Date(i.slaDueAt).getTime() < now);
    }).length;
    return { total: items.length, pending, overdue };
  }, [items]);

  const handleResolutionCaptured = async (capture) => {
    if (!resolvingIssue) return;
    try {
      await uploadMultipart(
        `/issues/${resolvingIssue.id}/resolution`,
        {
          description:
            resolutionNote.trim() || 'Field resolution completed and verified via live authority camera.',
          lat: String(capture.latitude),
          lng: String(capture.longitude),
          capturedAt: capture.capturedAt,
          accuracyMeters: String(capture.accuracyMeters || 20),
          deviceIntegrity: capture.deviceIntegrity
        },
        capture
      );
      setResolvingIssue(null);
      setResolutionNote('');
      await queryClient.invalidateQueries({ queryKey: ['authority-queue'] });
      showAlert('Resolution Submitted', 'Evidence submitted. Original citizen has been notified for verification.');
    } catch (err) {
      showAlert('Submission Error', err.response?.data?.message || err.message || 'Unable to submit resolution.');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>
            {user?.role === 'SUPER_ADMIN' ? 'SUPER ADMIN OVERSIGHT' : 'AUTHORITY WORKBENCH'}
          </Text>
          <Text style={styles.title}>Assigned Civic Queue</Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('Notifications')}>
          <Ionicons name="notifications-outline" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
      </View>

      {/* Dark Summary Card */}
      <View style={styles.heroCard}>
        <View style={styles.statCol}>
          <Text style={styles.statNum}>{counts.total}</Text>
          <Text style={styles.statLbl}>In Scope</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statCol}>
          <Text style={[styles.statNum, { color: COLORS.accentYellow }]}>{counts.pending}</Text>
          <Text style={styles.statLbl}>Needs Action</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statCol}>
          <Text style={[styles.statNum, { color: COLORS.primaryOrange }]}>{counts.overdue}</Text>
          <Text style={styles.statLbl}>SLA Overdue</Text>
        </View>
      </View>

      <View style={styles.filterRow}>
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterText, filter === f && styles.filterTextActive]}>
              {f.replace('_', ' ')}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {resolvingIssue ? (
        <View style={[styles.resolvePanel, SHADOWS.card]}>
          <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.textPrimary }}>
            Submit Live Resolution: {resolvingIssue.issueCode}
          </Text>
          <TextInput
            style={styles.noteInput}
            placeholder="Describe repair work performed..."
            placeholderTextColor={COLORS.textMuted}
            value={resolutionNote}
            onChangeText={setResolutionNote}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity style={styles.primaryAction} onPress={() => setCameraOpen(true)}>
              <Ionicons name="camera" size={15} color="#FFF" />
              <Text style={styles.primaryActionText}>Capture Live Proof</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setResolvingIssue(null)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {issuesQuery.isLoading ? (
        <ActivityIndicator color={COLORS.brandGreen} style={{ marginTop: 30 }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl refreshing={issuesQuery.isRefetching} onRefresh={issuesQuery.refetch} />
          }
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="checkmark-done-circle-outline" size={32} color={COLORS.brandGreen} />
              <Text style={styles.emptyTitle}>No complaints in this view</Text>
              <Text style={styles.emptySub}>Strict ward/department isolation is active on all queries.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const isOverdue =
              Boolean(item.slaBreachedAt) ||
              (item.slaDueAt &&
                !['SOLVED', 'RESOLUTION_SUBMITTED', 'PENDING_CITIZEN_VERIFICATION'].includes(item.status) &&
                new Date(item.slaDueAt).getTime() < Date.now());
            const canAct = !['SOLVED', 'RESOLUTION_SUBMITTED', 'PENDING_CITIZEN_VERIFICATION'].includes(item.status);
            return (
              <TouchableOpacity
                style={[styles.card, SHADOWS.card]}
                onPress={() => navigation.navigate('IssueDetails', { issueId: item.id })}
              >
                <View style={styles.cardTop}>
                  <Text style={styles.issueCode}>{item.issueCode}</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <SeverityBadge severity={item.severity} />
                    <StatusPill status={item.status} />
                  </View>
                </View>

                <Text style={styles.issueTitle}>{item.title}</Text>
                <Text style={styles.metaText} numberOfLines={1}>
                  {item.ward?.name || item.addressText || 'Municipal Jurisdiction'} • Reporter: {item.reporter?.displayName || 'JanVaani User'}
                </Text>

                <View style={styles.badgesRow}>
                  <Text style={styles.tagPill}>Source: {item.evidenceSource || 'LIVE_CAMERA'}</Text>
                  <Text style={styles.tagPill}>Esc L{item.escalationLevel || 0}</Text>
                  {isOverdue ? (
                    <Text style={[styles.tagPill, { backgroundColor: '#FEE2E2', color: '#B91C1C' }]}>SLA OVERDUE</Text>
                  ) : item.slaDueAt ? (
                    <Text style={styles.tagPill}>Due {new Date(item.slaDueAt).toLocaleDateString()}</Text>
                  ) : null}
                </View>

                {canAct && user?.role === 'AUTHORITY' ? (
                  <View style={styles.actionsRow}>
                    {item.status === 'REPORTED' ? (
                      <TouchableOpacity
                        style={styles.secondaryBtn}
                        onPress={() =>
                          statusMutation.mutate({
                            issueId: item.id,
                            status: 'SEEN_BY_AUTHORITY',
                            publicNote: 'Issue acknowledged by field authority.'
                          })
                        }
                      >
                        <Text style={styles.secondaryBtnText}>Acknowledge</Text>
                      </TouchableOpacity>
                    ) : null}
                    {item.status !== 'IN_PROGRESS' ? (
                      <TouchableOpacity
                        style={styles.secondaryBtn}
                        onPress={() =>
                          statusMutation.mutate({
                            issueId: item.id,
                            status: 'IN_PROGRESS',
                            publicNote: 'Field crew dispatched to repair issue.'
                          })
                        }
                      >
                        <Text style={styles.secondaryBtnText}>In Progress</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={styles.primaryAction}
                      onPress={() => setResolvingIssue(item)}
                    >
                      <Ionicons name="camera-outline" size={14} color="#FFF" />
                      <Text style={styles.primaryActionText}>Submit Proof</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          }}
        />
      )}

      <LiveCameraModal
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleResolutionCaptured}
        title="Capture Resolution Evidence"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 22, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  heroCard: {
    marginHorizontal: 16,
    backgroundColor: COLORS.darkSurface,
    borderRadius: RADIUS.xl,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around'
  },
  statCol: { alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '800', color: '#FFF' },
  statLbl: { fontSize: 11, fontWeight: '600', color: '#94A3B8', marginTop: 2 },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(255,255,255,0.14)' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingVertical: 12 },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  filterChipActive: { backgroundColor: COLORS.brandGreen, borderColor: COLORS.brandGreen },
  filterText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  filterTextActive: { color: '#FFF' },
  resolvePanel: {
    marginHorizontal: 16,
    marginBottom: 12,
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.brandGreen
  },
  noteInput: {
    backgroundColor: '#FAF8F3',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    marginVertical: 10
  },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 12
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  issueCode: { fontSize: 12, fontWeight: '800', color: COLORS.brandGreen },
  issueTitle: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginTop: 6 },
  metaText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 4 },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  tagPill: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  secondaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: '#FAF8F3'
  },
  secondaryBtnText: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary },
  primaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.brandGreen
  },
  primaryActionText: { fontSize: 11, fontWeight: '800', color: '#FFF' },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 7, justifyContent: 'center' },
  cancelText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  emptyBox: { alignItems: 'center', marginTop: 40, padding: 20 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginTop: 8 },
  emptySub: { fontSize: 12, color: COLORS.textSecondary, textAlign: 'center', marginTop: 4 }
});
