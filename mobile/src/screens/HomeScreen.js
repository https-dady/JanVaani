import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import React, { useEffect, useState } from 'react';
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
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

function formatDistance(meters) {
  if (meters === null || meters === undefined) return 'Nearby';
  if (meters < 1000) return `${Math.round(meters)} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export function HomeScreen({ navigation }) {
  const { user, socket } = useAuth();
  const queryClient = useQueryClient();
  const [coords, setCoords] = useState({ lat: 18.5308, lng: 73.8475 });
  const [locationLabel, setLocationLabel] = useState('NORTH CAMPUS, PUNE');

  useEffect(() => {
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted') return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setCoords({ lat, lng });
        setLocationLabel(`GPS ${lat.toFixed(3)}, ${lng.toFixed(3)}`);
        const geo = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
        if (geo?.[0]) {
          const area = [geo[0].district || geo[0].name, geo[0].city || geo[0].region]
            .filter(Boolean)
            .join(', ')
            .toUpperCase();
          if (area) setLocationLabel(area);
        }
      } catch {
        // Default neighborhood coordinates stay active if GPS unavailable
      }
    })();
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    const onUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ['home-nearby'] });
      queryClient.invalidateQueries({ queryKey: ['home-trending'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
    };
    socket.on('notification:new', onUpdate);
    socket.on('issue:created', onUpdate);
    return () => {
      socket.off('notification:new', onUpdate);
      socket.off('issue:created', onUpdate);
    };
  }, [socket, queryClient]);

  const nearbyQuery = useQuery({
    queryKey: ['home-nearby', coords.lat.toFixed(3), coords.lng.toFixed(3)],
    queryFn: async () => {
      const res = await api.get('/issues/feed', {
        params: { sort: 'nearby', lat: coords.lat, lng: coords.lng, radiusM: 15000, limit: 6 }
      });
      return res.data.data;
    }
  });

  const trendingQuery = useQuery({
    queryKey: ['home-trending'],
    queryFn: async () => {
      const res = await api.get('/issues/feed', { params: { sort: 'trending', limit: 6 } });
      return res.data.data;
    }
  });

  const notifQuery = useQuery({
    queryKey: ['notifications-count'],
    queryFn: async () => {
      const res = await api.get('/notifications', { params: { limit: 5 } });
      return res.data.data;
    }
  });

  const hypeMutation = useMutation({
    mutationFn: async ({ id, hyped }) => {
      if (hyped) return api.delete(`/issues/${id}/hype`);
      return api.post(`/issues/${id}/hype`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['home-trending'] });
      queryClient.invalidateQueries({ queryKey: ['home-nearby'] });
    },
    onError: (err) => {
      showAlert('Action Failed', err.response?.data?.message || 'Could not update Hype. Check connection.');
    }
  });

  const stats = nearbyQuery.data?.communityStats || trendingQuery.data?.communityStats || {
    reported: 0,
    inProgress: 0,
    resolved: 0
  };
  const nearbyItems = nearbyQuery.data?.items || [];
  const trendingItems = trendingQuery.data?.items || [];
  const unreadCount = notifQuery.data?.unreadCount || 0;
  const firstName = (user?.fullName || 'Citizen').split(' ')[0];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={nearbyQuery.isRefetching || trendingQuery.isRefetching}
            onRefresh={() => {
              nearbyQuery.refetch();
              trendingQuery.refetch();
              notifQuery.refetch();
            }}
          />
        }
      >
        <View style={styles.topHeader}>
          <View style={{ flex: 1 }}>
            <View style={styles.locationRow}>
              <Ionicons name="location-outline" size={13} color={COLORS.brandGreen} />
              <Text style={styles.locationText} numberOfLines={1}>
                {locationLabel}
              </Text>
            </View>
            <Text style={styles.greeting}>
              {getGreeting()}, {firstName}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.bellBtn}
            onPress={() => navigation.navigate('Notifications')}
          >
            <Ionicons name="notifications-outline" size={20} color={COLORS.textPrimary} />
            {unreadCount > 0 ? <View style={styles.unreadDot} /> : null}
          </TouchableOpacity>
        </View>

        {/* Dark Hero CTA Card matching UI reference */}
        <View style={styles.heroCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroEyebrow}>TAKE LOCAL ACTION</Text>
            <Text style={styles.heroTitle}>Spot an issue?</Text>
            <Text style={styles.heroSub}>Send it to the right authority.</Text>
            <TouchableOpacity
              style={styles.heroBtn}
              activeOpacity={0.9}
              onPress={() => navigation.navigate('Report')}
            >
              <Ionicons name="add" size={16} color="#000" />
              <Text style={styles.heroBtnText}>Report issue</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.radarOuter}>
            <View style={styles.radarInner}>
              <Ionicons name="location" size={30} color={COLORS.successDot} />
            </View>
          </View>
        </View>

        {/* Community Activity */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Community activity</Text>
          <Text style={styles.sectionActionMuted}>Last 30 days</Text>
        </View>

        <View style={styles.statsRow}>
          <View style={[styles.statCard, SHADOWS.card]}>
            <Text style={styles.statNum}>{stats.reported}</Text>
            <Text style={styles.statLabel}>Reported</Text>
          </View>
          <View style={[styles.statCard, SHADOWS.card]}>
            <Text style={[styles.statNum, { color: COLORS.warningText }]}>{stats.inProgress}</Text>
            <Text style={styles.statLabel}>In progress</Text>
          </View>
          <View style={[styles.statCard, SHADOWS.card]}>
            <Text style={[styles.statNum, { color: COLORS.brandGreen }]}>{stats.resolved}</Text>
            <Text style={styles.statLabel}>Resolved</Text>
          </View>
        </View>

        {/* Nearby Issues */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Nearby issues</Text>
          <TouchableOpacity onPress={() => navigation.navigate('Explore')}>
            <Text style={styles.sectionLink}>View map</Text>
          </TouchableOpacity>
        </View>

        {nearbyQuery.isLoading ? (
          <ActivityIndicator color={COLORS.brandGreen} style={{ marginVertical: 18 }} />
        ) : nearbyItems.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No nearby civic reports within 15 km of your current coordinates.</Text>
            <TouchableOpacity
              style={{ marginTop: 10, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: COLORS.mintSurface }}
              onPress={() => {
                setCoords({ lat: 18.5308, lng: 73.8475 });
                setLocationLabel('NORTH CAMPUS, PUNE');
              }}
            >
              <Text style={{ color: COLORS.brandGreenDark, fontWeight: '700', fontSize: 12 }}>
                Browse Active Municipal Zone (Pune)
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          nearbyItems.slice(0, 4).map((item) => (
            <TouchableOpacity
              key={item.id}
              style={[styles.issueRowCard, SHADOWS.card]}
              onPress={() => navigation.navigate('IssueDetails', { issueId: item.id })}
            >
              <View style={styles.iconSquare}>
                <Ionicons name="alert-circle-outline" size={20} color={COLORS.brandGreen} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.issueTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.issueMeta} numberOfLines={1}>
                  {formatDistance(item.distanceMeters)} • {item.categoryLabel}
                </Text>
              </View>
              <StatusPill status={item.status} />
            </TouchableOpacity>
          ))
        )}

        {/* Trending Complaints & Social Feed */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Trending complaints</Text>
          <Text style={styles.sectionActionMuted}>Most hyped</Text>
        </View>

        {trendingItems.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={[styles.issueRowCard, SHADOWS.card]}
            onPress={() => navigation.navigate('IssueDetails', { issueId: item.id })}
          >
            <View style={styles.iconSquare}>
              <Ionicons name="flame-outline" size={20} color={COLORS.primaryOrange} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.issueTitle} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={styles.issueMeta} numberOfLines={1}>
                {item.categoryLabel} • {item.commentCount} comments
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.hypeBtn, item.isHypedByViewer && styles.hypeBtnActive]}
              onPress={() => hypeMutation.mutate({ id: item.id, hyped: item.isHypedByViewer })}
            >
              <Ionicons
                name="arrow-up"
                size={14}
                color={item.isHypedByViewer ? '#FFF' : COLORS.textPrimary}
              />
              <Text style={[styles.hypeText, item.isHypedByViewer && { color: '#FFF' }]}>
                {item.hypeCount}
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 28 },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16
  },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationText: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 0.7 },
  greeting: { fontSize: 24, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2 },
  bellBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  unreadDot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primaryOrange
  },
  heroCard: {
    backgroundColor: COLORS.darkSurface,
    borderRadius: RADIUS.xl,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 22
  },
  heroEyebrow: { color: COLORS.accentYellow, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  heroTitle: { color: '#FFF', fontSize: 22, fontWeight: '800', marginTop: 4 },
  heroSub: { color: '#CBD5E1', fontSize: 13, marginTop: 4, marginBottom: 14 },
  heroBtn: {
    backgroundColor: COLORS.primaryOrange,
    borderRadius: RADIUS.pill,
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6
  },
  heroBtnText: { color: '#000', fontWeight: '800', fontSize: 13 },
  radarOuter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10
  },
  radarInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    marginTop: 4
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary },
  sectionActionMuted: { fontSize: 12, color: COLORS.brandGreen, fontWeight: '600' },
  sectionLink: { fontSize: 13, color: COLORS.brandGreen, fontWeight: '700' },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  statCard: {
    flex: 1,
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  statNum: { fontSize: 22, fontWeight: '800', color: COLORS.textPrimary },
  statLabel: { fontSize: 11, color: COLORS.textSecondary, marginTop: 4, fontWeight: '600' },
  issueRowCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  iconSquare: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.mintSurface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  issueTitle: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  issueMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  hypeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.lightBackground,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill
  },
  hypeBtnActive: { backgroundColor: COLORS.brandGreen },
  hypeText: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary },
  emptyCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 18,
    alignItems: 'center',
    marginBottom: 14
  },
  emptyText: { color: COLORS.textSecondary, fontSize: 13 }
});
