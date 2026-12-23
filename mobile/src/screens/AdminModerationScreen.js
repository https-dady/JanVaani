import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function AdminModerationScreen({ navigation }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('cases'); // cases | appeals | routing
  const [notes, setNotes] = useState({});
  const [assignWard, setAssignWard] = useState({});
  const [assignDept, setAssignDept] = useState({});

  const modQuery = useQuery({
    queryKey: ['admin-moderation-mobile'],
    queryFn: async () => {
      const [cRes, aRes, uRes, wRes, dRes] = await Promise.all([
        api.get('/moderation/cases', { params: { status: 'PENDING_REVIEW' } }),
        api.get('/moderation/appeals', { params: { status: 'PENDING' } }),
        api.get('/moderation/unassigned-issues'),
        api.get('/admin/jurisdictions/wards'),
        api.get('/admin/departments')
      ]);
      return {
        cases: cRes.data.data || [],
        appeals: aRes.data.data || [],
        unassigned: uRes.data.data || [],
        wards: wRes.data.data || [],
        depts: dRes.data.data || []
      };
    }
  });

  const caseMutation = useMutation({
    mutationFn: async ({ caseId, decision }) => {
      const note =
        (notes[caseId] || '').trim() ||
        (decision === 'DISMISS' ? 'Dismissed as valid civic evidence.' : 'Confirmed policy violation.');
      return api.post(`/moderation/cases/${caseId}/review`, { decision, notes: note });
    },
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin-moderation-mobile'] });
      showAlert(
        'Moderation Saved',
        vars.decision === 'DISMISS' ? 'Flag dismissed cleanly.' : 'Confirmed strike recorded.'
      );
    },
    onError: (e) => showAlert('Review Error', e.response?.data?.message || 'Action failed')
  });

  const appealMutation = useMutation({
    mutationFn: async ({ appealId, decision }) => {
      const decisionNote =
        (notes[`appeal-${appealId}`] || '').trim() ||
        (decision === 'APPROVE' ? 'Approved after moderation review.' : 'Appeal rejected after verification.');
      return api.post(`/moderation/appeals/${appealId}/review`, { decision, decisionNote });
    },
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin-moderation-mobile'] });
      showAlert('Appeal Updated', `Appeal ${vars.decision === 'APPROVE' ? 'approved' : 'rejected'}.`);
    },
    onError: (e) => showAlert('Appeal Error', e.response?.data?.message || 'Action failed')
  });

  const assignMutation = useMutation({
    mutationFn: async ({ issueId }) => {
      const wardId = assignWard[issueId];
      const departmentId = assignDept[issueId];
      if (!wardId || !departmentId) throw new Error('Select a ward and department first.');
      return api.post(`/moderation/issues/${issueId}/assign-jurisdiction`, {
        wardId,
        departmentId,
        notes: 'Manually assigned via Super Admin mobile app.'
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-moderation-mobile'] });
      showAlert('Jurisdiction Assigned', 'Complaint routed to ward authority.');
    },
    onError: (e) => showAlert('Routing Error', e.response?.data?.message || e.message)
  });

  const data = modQuery.data || { cases: [], appeals: [], unassigned: [], wards: [], depts: [] };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>SUPER ADMIN CONSOLE</Text>
          <Text style={styles.title}>Moderation & Routing</Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('Notifications')}>
          <Ionicons name="notifications-outline" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
      </View>

      <View style={styles.tabsRow}>
        {[
          ['cases', `Flagged (${data.cases.length})`],
          ['appeals', `Appeals (${data.appeals.length})`],
          ['routing', `Unassigned (${data.unassigned.length})`]
        ].map(([k, lbl]) => (
          <TouchableOpacity
            key={k}
            style={[styles.tabPill, tab === k && styles.tabPillActive]}
            onPress={() => setTab(k)}
          >
            <Text style={[styles.tabText, tab === k && styles.tabTextActive]}>{lbl}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 30 }}
        refreshControl={
          <RefreshControl refreshing={modQuery.isRefetching} onRefresh={modQuery.refetch} />
        }
      >
        {modQuery.isLoading ? (
          <ActivityIndicator color={COLORS.brandGreen} style={{ marginTop: 24 }} />
        ) : null}

        {tab === 'cases' ? (
          data.cases.length === 0 ? (
            <Text style={styles.emptyText}>No flagged complaints awaiting review.</Text>
          ) : (
            data.cases.map((c) => (
              <View key={c.id} style={[styles.card, SHADOWS.card]}>
                <View style={styles.rowBetween}>
                  <Text style={styles.code}>{c.issue?.issueCode || 'FLAGGED'}</Text>
                  <Text style={styles.badge}>
                    {c.triggerSource} • {c.evidenceSource || 'LIVE_CAMERA'}
                  </Text>
                </View>
                <Text style={styles.cardTitle}>{c.issue?.title}</Text>
                {c.imageUrls?.[0] ? (
                  <Image source={{ uri: c.imageUrls[0] }} style={styles.previewImg} />
                ) : null}
                <Text style={styles.meta}>
                  Selected: {c.selectedCategory} | Predicted: {c.predictedCategory || 'N/A'} (
                  {typeof c.aiConfidence === 'number' ? `${Math.round(c.aiConfidence * 100)}%` : 'N/A'})
                </Text>
                <Text style={styles.meta}>
                  Reasons: {(c.reasons || []).join(', ')} • Active Strikes:{' '}
                  {c.reporterSummary?.activeStrikeCount ?? 0}/3
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Moderator review note..."
                  placeholderTextColor={COLORS.textMuted}
                  value={notes[c.id] || ''}
                  onChangeText={(txt) => setNotes((p) => ({ ...p, [c.id]: txt }))}
                />
                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={styles.dismissBtn}
                    onPress={() => caseMutation.mutate({ caseId: c.id, decision: 'DISMISS' })}
                  >
                    <Text style={styles.dismissText}>Dismiss Flag</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.confirmBtn}
                    onPress={() =>
                      caseMutation.mutate({ caseId: c.id, decision: 'CONFIRM_VIOLATION' })
                    }
                  >
                    <Text style={styles.confirmText}>Confirm Strike</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )
        ) : null}

        {tab === 'appeals' ? (
          data.appeals.length === 0 ? (
            <Text style={styles.emptyText}>No pending citizen appeals.</Text>
          ) : (
            data.appeals.map((a) => (
              <View key={a.id || a._id} style={[styles.card, SHADOWS.card]}>
                <Text style={styles.code}>{a.type}</Text>
                <Text style={styles.cardTitle}>
                  Strikes: {a.userId?.activeStrikeCount ?? 0}/3 ({a.userId?.status})
                </Text>
                <Text style={styles.meta}>Citizen reason: {a.reason}</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Appeal decision note..."
                  placeholderTextColor={COLORS.textMuted}
                  value={notes[`appeal-${a.id || a._id}`] || ''}
                  onChangeText={(txt) =>
                    setNotes((p) => ({ ...p, [`appeal-${a.id || a._id}`]: txt }))
                  }
                />
                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={styles.dismissBtn}
                    onPress={() =>
                      appealMutation.mutate({ appealId: a.id || a._id, decision: 'APPROVE' })
                    }
                  >
                    <Text style={styles.dismissText}>Approve & Reinstate</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.confirmBtn}
                    onPress={() =>
                      appealMutation.mutate({ appealId: a.id || a._id, decision: 'REJECT' })
                    }
                  >
                    <Text style={styles.confirmText}>Reject Appeal</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )
        ) : null}

        {tab === 'routing' ? (
          data.unassigned.length === 0 ? (
            <Text style={styles.emptyText}>All issues are cleanly assigned.</Text>
          ) : (
            data.unassigned.map((iss) => (
              <View key={iss.id} style={[styles.card, SHADOWS.card]}>
                <Text style={styles.code}>
                  {iss.issueCode} • {iss.routingStatus}
                </Text>
                <Text style={styles.cardTitle}>{iss.title}</Text>
                <Text style={styles.meta}>Select Ward:</Text>
                <View style={styles.chipWrap}>
                  {data.wards.slice(0, 6).map((w) => (
                    <TouchableOpacity
                      key={w._id}
                      style={[
                        styles.pickChip,
                        assignWard[iss.id] === w._id && styles.pickChipActive
                      ]}
                      onPress={() => setAssignWard((p) => ({ ...p, [iss.id]: w._id }))}
                    >
                      <Text style={styles.pickChipText}>{w.name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.meta}>Select Department:</Text>
                <View style={styles.chipWrap}>
                  {data.depts.slice(0, 6).map((d) => (
                    <TouchableOpacity
                      key={d._id}
                      style={[
                        styles.pickChip,
                        assignDept[iss.id] === d._id && styles.pickChipActive
                      ]}
                      onPress={() => setAssignDept((p) => ({ ...p, [iss.id]: d._id }))}
                    >
                      <Text style={styles.pickChipText}>{d.name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity
                  style={[styles.dismissBtn, { marginTop: 10, alignSelf: 'flex-start' }]}
                  onPress={() => assignMutation.mutate({ issueId: iss.id })}
                >
                  <Text style={styles.dismissText}>Assign Jurisdiction</Text>
                </TouchableOpacity>
              </View>
            ))
          )
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.primaryOrange, letterSpacing: 1 },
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
  tabsRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  tabPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: 'center'
  },
  tabPillActive: { backgroundColor: COLORS.darkSurface, borderColor: COLORS.darkSurface },
  tabText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  tabTextActive: { color: '#FFF' },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 12
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  code: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen },
  badge: { fontSize: 10, fontWeight: '700', color: '#92400E', backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginTop: 6 },
  previewImg: { width: '100%', height: 130, borderRadius: RADIUS.md, marginVertical: 8 },
  meta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 4 },
  input: {
    backgroundColor: '#FAF8F3',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    marginTop: 8
  },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  dismissBtn: { backgroundColor: COLORS.brandGreen, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  dismissText: { color: '#FFF', fontSize: 11, fontWeight: '800' },
  confirmBtn: { backgroundColor: '#DC2626', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  confirmText: { color: '#FFF', fontSize: 11, fontWeight: '800' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  pickChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#F3F4F6' },
  pickChipActive: { backgroundColor: COLORS.mintSurface, borderWidth: 1, borderColor: COLORS.brandGreen },
  pickChipText: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary },
  emptyText: { textAlign: 'center', color: COLORS.textSecondary, marginTop: 32, fontSize: 13 }
});
