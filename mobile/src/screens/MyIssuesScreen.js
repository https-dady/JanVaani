import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { StatusPill } from '../components/StatusPill';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';

const TABS = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'ESCALATED', label: 'Escalated' },
  { key: 'RESOLVED', label: 'Resolved' }
];

export function MyIssuesScreen({ navigation }) {
  const [activeTab, setActiveTab] = useState('PENDING');

  const query = useQuery({
    queryKey: ['my-issues', activeTab],
    queryFn: async () => {
      const res = await api.get('/issues/my', { params: { bucket: activeTab } });
      return res.data.data;
    }
  });

  const summary = query.data?.summary || {
    totalReports: 0,
    openReports: 0,
    resolvedReports: 0,
    counts: { PENDING: 0, IN_PROGRESS: 0, ESCALATED: 0, RESOLVED: 0 }
  };
  const items = query.data?.items || [];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={query.refetch} />}
      >
        <Text style={styles.eyebrow}>YOUR REPORTS</Text>
        <Text style={styles.title}>My issues</Text>
        <Text style={styles.subtitle}>Track your reports from submission to verified resolution.</Text>

        {/* Dark Glance Summary Card matching UI reference */}
        <View style={styles.glanceCard}>
          <Text style={styles.glanceEyebrow}>REPORTS AT A GLANCE</Text>
          <View style={styles.glanceRow}>
            <View style={styles.glanceCol}>
              <Text style={styles.glanceNum}>{summary.totalReports}</Text>
              <Text style={styles.glanceLabel}>Total reports</Text>
            </View>
            <View style={styles.glanceCol}>
              <Text style={styles.glanceNum}>{summary.openReports}</Text>
              <Text style={styles.glanceLabel}>Open</Text>
            </View>
            <View style={styles.glanceCol}>
              <Text style={styles.glanceNum}>{summary.resolvedReports}</Text>
              <Text style={styles.glanceLabel}>Resolved</Text>
            </View>
          </View>
        </View>

        {/* 4 Segmented Tabs */}
        <View style={styles.tabsWrap}>
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
                onPress={() => setActiveTab(t.key)}
              >
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{t.label}</Text>
                <Text style={[styles.tabCount, active && styles.tabLabelActive]}>
                  {summary.counts?.[t.key] ?? 0}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.sectionTitle}>
          {TABS.find((t) => t.key === activeTab)?.label} reports
        </Text>

        {query.isLoading ? (
          <ActivityIndicator color={COLORS.brandGreen} style={{ marginVertical: 20 }} />
        ) : query.isError ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>Unable to load your issues. Pull down or tap to retry.</Text>
            <TouchableOpacity onPress={() => query.refetch()} style={{ marginTop: 10 }}>
              <Text style={{ color: COLORS.brandGreen, fontWeight: '700' }}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No reports in this category yet.</Text>
          </View>
        ) : (
          items.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={[styles.reportCard, SHADOWS.card]}
              onPress={() => navigation.navigate('IssueDetails', { issueId: item.id })}
            >
              <View style={styles.cardTop}>
                <Text style={styles.codeDate}>
                  #{item.issueCode} • {new Date(item.createdAt).toLocaleDateString()}
                </Text>
                <StatusPill status={item.status} />
              </View>
              <View style={styles.cardMid}>
                <View style={styles.iconBox}>
                  <Ionicons name="construct-outline" size={18} color={COLORS.brandGreen} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {item.ward?.name || item.addressText} • {item.categoryLabel}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              </View>
              <Text style={styles.latestNote}>{item.latestPublicUpdate}</Text>
            </TouchableOpacity>
          ))
        )}

        <View style={styles.tipBanner}>
          <Ionicons name="notifications-outline" size={16} color={COLORS.brandGreen} />
          <Text style={styles.tipText}>You'll get a notification when an authority posts an update.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 30 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  subtitle: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, marginBottom: 14 },
  glanceCard: {
    backgroundColor: COLORS.darkSurface,
    borderRadius: RADIUS.xl,
    padding: 18,
    marginBottom: 16
  },
  glanceEyebrow: { color: COLORS.accentYellow, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  glanceRow: { flexDirection: 'row', marginTop: 12 },
  glanceCol: { flex: 1 },
  glanceNum: { color: '#FFF', fontSize: 26, fontWeight: '800' },
  glanceLabel: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  tabsWrap: {
    flexDirection: 'row',
    backgroundColor: '#EAE6DC',
    borderRadius: RADIUS.lg,
    padding: 4,
    marginBottom: 16
  },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: RADIUS.md },
  tabBtnActive: { backgroundColor: '#FFF' },
  tabLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  tabCount: { fontSize: 12, fontWeight: '800', color: COLORS.textSecondary, marginTop: 2 },
  tabLabelActive: { color: COLORS.brandGreen },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 10 },
  reportCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  codeDate: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '600' },
  cardMid: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.mintSurface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: COLORS.textPrimary },
  cardMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  latestNote: { fontSize: 12, color: COLORS.textSecondary, marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F3F4F6' },
  tipBanner: {
    marginTop: 6,
    backgroundColor: COLORS.mintSurface,
    borderRadius: RADIUS.md,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  tipText: { fontSize: 12, color: COLORS.brandGreenDark, fontWeight: '600', flex: 1 },
  emptyCard: { backgroundColor: '#FFF', borderRadius: RADIUS.lg, padding: 20, alignItems: 'center', marginBottom: 12 },
  emptyText: { color: COLORS.textSecondary, fontSize: 13 }
});
