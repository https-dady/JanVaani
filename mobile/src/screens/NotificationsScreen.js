import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { COLORS, RADIUS } from '../theme/tokens';

export function NotificationsScreen({ navigation }) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      const res = await api.get('/notifications');
      return res.data.data;
    }
  });

  const markAllMutation = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
    }
  });

  const markReadMutation = useMutation({
    mutationFn: (id) => api.patch(`/notifications/${id}/read`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
    }
  });

  const items = query.data?.items || [];
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayItems = items.filter((n) => new Date(n.createdAt) >= startOfToday);
  const earlierItems = items.filter((n) => new Date(n.createdAt) < startOfToday);

  const renderGroup = (title, list) => {
    if (list.length === 0) return null;
    return (
      <View style={{ marginBottom: 16 }}>
        <Text style={styles.groupHeading}>{title}</Text>
        {list.map((n) => (
          <TouchableOpacity
            key={n.id}
            style={[styles.notifCard, !n.isRead && styles.notifUnread]}
            onPress={() => {
              if (!n.isRead) markReadMutation.mutate(n.id);
              if (n.issueId) navigation.navigate('IssueDetails', { issueId: String(n.issueId) });
            }}
          >
            <View style={styles.iconBox}>
              <Ionicons name="notifications" size={16} color={COLORS.brandGreen} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.notifTitle}>{n.title}</Text>
              <Text style={styles.notifBody}>{n.body}</Text>
              <Text style={styles.notifTime}>{new Date(n.createdAt).toLocaleString()}</Text>
            </View>
            {!n.isRead ? <View style={styles.unreadDot} /> : null}
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => markAllMutation.mutate()}>
            <Text style={styles.markAll}>Mark all as read</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.eyebrow}>INBOX</Text>
        <Text style={styles.title}>Notifications</Text>
        <Text style={styles.subtitle}>Updates from your reports, escalations, and the community.</Text>

        {query.isLoading ? (
          <ActivityIndicator color={COLORS.brandGreen} style={{ marginTop: 24 }} />
        ) : query.isError ? (
          <View style={styles.emptyCard}>
            <Text style={styles.notifBody}>Could not load notifications. Check your connection.</Text>
            <TouchableOpacity onPress={() => query.refetch()} style={{ marginTop: 10 }}>
              <Text style={styles.markAll}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.notifBody}>You're all caught up. No notifications yet.</Text>
          </View>
        ) : (
          <>
            {renderGroup('Today', todayItems)}
            {renderGroup('Earlier', earlierItems)}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 32 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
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
  markAll: { fontSize: 13, fontWeight: '700', color: COLORS.brandGreen },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  subtitle: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, marginBottom: 18 },
  groupHeading: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 10 },
  notifCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12
  },
  notifUnread: {
    backgroundColor: COLORS.mintSurface,
    borderColor: COLORS.mintBorder
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  notifTitle: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  notifBody: { fontSize: 12, color: COLORS.textSecondary, marginTop: 3, lineHeight: 17 },
  notifTime: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.brandGreen, marginTop: 6 },
  emptyCard: { backgroundColor: '#FFF', borderRadius: RADIUS.lg, padding: 22, alignItems: 'center' }
});
