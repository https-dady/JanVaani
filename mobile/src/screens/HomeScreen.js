import { Ionicons } from '@expo/vector-icons';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { FullScreenMediaModal } from '../components/FullScreenMediaModal';
import { IssueFeedCard } from '../components/IssueFeedCard';
import { PrimaryButton } from '../components/PrimaryButton';
import { useAuth } from '../context/AuthContext';
import { CATEGORIES, COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

const SORT_OPTIONS = [
  { key: 'relevant', label: 'Relevant', icon: 'sparkles-outline' },
  { key: 'latest', label: 'Latest', icon: 'time-outline' },
  { key: 'nearby', label: 'Nearby', icon: 'navigate-outline' },
  { key: 'trending', label: 'Most Hyped', icon: 'flame-outline' }
];

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function FeedSkeletonList() {
  return (
    <View style={{ paddingHorizontal: 16 }}>
      {[1, 2].map((idx) => (
        <View key={idx} style={[styles.skeletonCard, SHADOWS.card]}>
          <View style={styles.skeletonHeader}>
            <View style={styles.skeletonAvatar} />
            <View style={{ flex: 1, gap: 6 }}>
              <View style={[styles.skeletonLine, { width: '42%' }]} />
              <View style={[styles.skeletonLine, { width: '68%', height: 10 }]} />
            </View>
          </View>
          <View style={styles.skeletonMedia} />
          <View style={{ padding: 14, gap: 8 }}>
            <View style={[styles.skeletonLine, { width: '80%' }]} />
            <View style={[styles.skeletonLine, { width: '95%', height: 10 }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function HomeScreen({ navigation }) {
  const { user, socket } = useAuth();
  const queryClient = useQueryClient();

  const [coords, setCoords] = useState({ lat: 18.5308, lng: 73.8475 });
  const [locationLabel, setLocationLabel] = useState('NORTH CAMPUS, PUNE');
  const [sortBy, setSortBy] = useState('relevant');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [optionsIssue, setOptionsIssue] = useState(null);
  const [lightbox, setLightbox] = useState({ visible: false, urls: [], index: 0, title: '', issueCode: '' });

  const detectLocation = useCallback(async () => {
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
      // Keep default active civic zone if browser/device GPS unavailable
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.navigator?.webdriver) return;
    detectLocation();
  }, [detectLocation]);

  const feedQueryKey = useMemo(
    () => [
      'social-feed',
      sortBy,
      selectedCategory,
      sortBy === 'nearby' ? coords.lat.toFixed(3) : 'all',
      sortBy === 'nearby' ? coords.lng.toFixed(3) : 'all'
    ],
    [sortBy, selectedCategory, coords.lat, coords.lng]
  );

  const feedQuery = useInfiniteQuery({
    queryKey: feedQueryKey,
    initialPageParam: 1,
    queryFn: async ({ pageParam = 1 }) => {
      const params = {
        sort: sortBy,
        page: pageParam,
        limit: 8,
        ...(selectedCategory ? { category: selectedCategory } : {})
      };
      if (sortBy === 'nearby') {
        params.lat = coords.lat;
        params.lng = coords.lng;
        params.radiusM = 15000;
      }
      const res = await api.get('/issues/feed', { params });
      return res.data.data;
    },
    getNextPageParam: (lastPage) =>
      lastPage?.pagination?.hasMore ? (lastPage.pagination.page || 1) + 1 : undefined
  });

  const notifQuery = useQuery({
    queryKey: ['notifications-count'],
    queryFn: async () => {
      const res = await api.get('/notifications', { params: { limit: 5 } });
      return res.data.data;
    }
  });

  useEffect(() => {
    if (!socket) return undefined;
    const onUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
    };
    socket.on('notification:new', onUpdate);
    socket.on('issue:created', onUpdate);
    socket.on('issue:hyped', onUpdate);
    socket.on('issue:commented', onUpdate);
    return () => {
      socket.off('notification:new', onUpdate);
      socket.off('issue:created', onUpdate);
      socket.off('issue:hyped', onUpdate);
      socket.off('issue:commented', onUpdate);
    };
  }, [socket, queryClient]);

  const hypeMutation = useMutation({
    mutationFn: async ({ id, hyped }) => {
      if (hyped) return api.delete(`/issues/${id}/hype`);
      return api.post(`/issues/${id}/hype`);
    },
    onMutate: async ({ id, hyped }) => {
      await queryClient.cancelQueries({ queryKey: ['social-feed'] });
      const previous = queryClient.getQueriesData({ queryKey: ['social-feed'] });

      queryClient.setQueriesData({ queryKey: ['social-feed'] }, (old) => {
        if (!old?.pages) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: (page.items || []).map((item) => {
              if (item.id !== id) return item;
              const nextHyped = !hyped;
              const nextCount = Math.max(0, (item.hypeCount || 0) + (nextHyped ? 1 : -1));
              return { ...item, isHypedByViewer: nextHyped, hypeCount: nextCount };
            })
          }))
        };
      });

      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        context.previous.forEach(([key, val]) => queryClient.setQueryData(key, val));
      }
      showAlert('Hype Failed', err.response?.data?.message || 'Could not update Hype. Check connection.');
    },
    onSettled: (_data, _err, vars) => {
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
      queryClient.invalidateQueries({ queryKey: ['issue-detail', vars.id] });
    }
  });

  const handleShareIssue = async (issue) => {
    try {
      const res = await api.post(`/issues/${issue.id}/share`);
      const meta = res.data.data;
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
      queryClient.invalidateQueries({ queryKey: ['issue-detail', issue.id] });

      const message = `${issue.title}\n\n${issue.description}\n\nLocation: ${issue.addressText || issue.ward?.name || 'Civic Report'}\nTrack: ${meta.shareUrl}`;
      const shareResult = await Share.share({
        title: `[JanVaani ${issue.issueCode}] ${issue.title}`,
        message,
        url: meta.shareUrl
      });
      if (shareResult?.action === Share.dismissedAction) return;
    } catch {
      navigation.navigate('IssueShare', { issue });
    }
  };

  const handleCopyLink = async (issue) => {
    try {
      const res = await api.post(`/issues/${issue.id}/share`);
      await Clipboard.setStringAsync(res.data.data.shareUrl);
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
      setOptionsIssue(null);
      showAlert('Link Copied', `Canonical JanVaani link copied:\n${res.data.data.shareUrl}`);
    } catch (err) {
      showAlert('Copy Failed', err.response?.data?.message || err.message || 'Unable to copy issue link.');
    }
  };

  const handleJumpToMap = (issue) => {
    setOptionsIssue(null);
    navigation.navigate('Explore', {
      focusIssue: issue,
      focusedAt: Date.now()
    });
  };

  const items = useMemo(
    () => (feedQuery.data?.pages || []).flatMap((p) => p?.items || []),
    [feedQuery.data]
  );

  const stats = feedQuery.data?.pages?.[0]?.communityStats || {
    reported: 0,
    inProgress: 0,
    resolved: 0
  };
  const totalMatching = feedQuery.data?.pages?.[0]?.pagination?.total ?? items.length;
  const unreadCount = notifQuery.data?.unreadCount || 0;
  const firstName = (user?.fullName || 'Citizen').split(' ')[0];

  const renderFeedHeader = () => (
    <View style={styles.headerContainer}>
      {/* Compact Social Brand Header */}
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <View style={styles.brandRow}>
            <Text style={styles.brandTitle}>JanVaani</Text>
            <View style={styles.liveDotBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveBadgeText}>CIVIC FEED</Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.locationRow}
            onPress={() => {
              setCoords({ lat: 18.5308, lng: 73.8475 });
              setLocationLabel('NORTH CAMPUS, PUNE');
            }}
          >
            <Ionicons name="location-outline" size={13} color={COLORS.brandGreen} />
            <Text style={styles.locationText} numberOfLines={1}>
              {locationLabel} • {getGreeting()}, {firstName}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.topActions}>
          <TouchableOpacity
            style={styles.quickReportPill}
            onPress={() => navigation.navigate('Report')}
            accessibilityLabel="Report a new civic issue"
          >
            <Ionicons name="camera-outline" size={15} color="#000" />
            <Text style={styles.quickReportText}>Report</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.bellBtn}
            onPress={() => navigation.navigate('Notifications')}
            accessibilityLabel="Open notifications"
          >
            <Ionicons name="notifications-outline" size={20} color={COLORS.textPrimary} />
            {unreadCount > 0 ? <View style={styles.unreadDot} /> : null}
          </TouchableOpacity>
        </View>
      </View>

      {/* Compact Community Pulse Banner */}
      <View style={styles.pulseCard}>
        <View style={styles.pulseStats}>
          <View style={styles.pulseMetric}>
            <Text style={styles.pulseNum}>{stats.reported}</Text>
            <Text style={styles.pulseLabel}>Reported</Text>
          </View>
          <View style={styles.pulseDivider} />
          <View style={styles.pulseMetric}>
            <Text style={[styles.pulseNum, { color: COLORS.accentYellow }]}>{stats.inProgress}</Text>
            <Text style={styles.pulseLabel}>Active</Text>
          </View>
          <View style={styles.pulseDivider} />
          <View style={styles.pulseMetric}>
            <Text style={[styles.pulseNum, { color: COLORS.successDot }]}>{stats.resolved}</Text>
            <Text style={styles.pulseLabel}>Solved</Text>
          </View>
        </View>
        <TouchableOpacity style={styles.pulseMapLink} onPress={() => navigation.navigate('Explore')}>
          <Ionicons name="map" size={14} color="#FFF" />
          <Text style={styles.pulseMapText}>OSM Map</Text>
        </TouchableOpacity>
      </View>

      {/* Category Filter Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScroll}
      >
        <TouchableOpacity
          style={[styles.catChip, selectedCategory === '' && styles.catChipActive]}
          onPress={() => setSelectedCategory('')}
        >
          <Text style={[styles.catChipText, selectedCategory === '' && styles.catChipTextActive]}>
            All Posts
          </Text>
        </TouchableOpacity>
        {CATEGORIES.map((c) => (
          <TouchableOpacity
            key={c.code}
            style={[styles.catChip, selectedCategory === c.code && styles.catChipActive]}
            onPress={() => setSelectedCategory((prev) => (prev === c.code ? '' : c.code))}
          >
            <Ionicons
              name={c.icon}
              size={13}
              color={selectedCategory === c.code ? '#FFF' : COLORS.brandGreen}
            />
            <Text style={[styles.catChipText, selectedCategory === c.code && styles.catChipTextActive]}>
              {c.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Sort Selector */}
      <View style={styles.sortBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortScroll}>
          {SORT_OPTIONS.map((opt) => {
            const active = sortBy === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[styles.sortPill, active && styles.sortPillActive]}
                onPress={() => setSortBy(opt.key)}
              >
                <Ionicons
                  name={opt.icon}
                  size={13}
                  color={active ? '#000' : COLORS.textSecondary}
                />
                <Text style={[styles.sortText, active && styles.sortTextActive]}>{opt.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <Text style={styles.totalCountText}>{totalMatching} posts</Text>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <FlatList
        data={feedQuery.isLoading ? [] : items}
        keyExtractor={(item) => String(item.id)}
        ListHeaderComponent={renderFeedHeader}
        contentContainerStyle={styles.feedContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={feedQuery.isRefetching && !feedQuery.isFetchingNextPage}
            onRefresh={() => {
              feedQuery.refetch();
              notifQuery.refetch();
            }}
          />
        }
        onEndReached={() => {
          if (feedQuery.hasNextPage && !feedQuery.isFetchingNextPage) {
            feedQuery.fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.45}
        renderItem={({ item }) => (
          <View style={styles.cardPad}>
            <IssueFeedCard
              issue={item}
              onOpenDetails={(iss) => navigation.navigate('IssueDetails', { issueId: iss.id })}
              onToggleHype={(iss) =>
                hypeMutation.mutate({ id: iss.id, hyped: Boolean(iss.isHypedByViewer) })
              }
              onOpenComments={(iss) =>
                navigation.navigate('IssueComments', {
                  issueId: iss.id,
                  issueTitle: iss.title
                })
              }
              onShareIssue={handleShareIssue}
              onViewOnMap={handleJumpToMap}
              onOpenOptions={(iss) => setOptionsIssue(iss)}
              onOpenFullscreenMedia={(urls, idx, iss) =>
                setLightbox({
                  visible: true,
                  urls,
                  index: idx,
                  title: iss.title,
                  issueCode: iss.issueCode
                })
              }
            />
          </View>
        )}
        ListEmptyComponent={
          feedQuery.isLoading ? (
            <FeedSkeletonList />
          ) : feedQuery.isError ? (
            <View style={styles.stateCard}>
              <Ionicons name="cloud-offline-outline" size={34} color={COLORS.dangerText} />
              <Text style={styles.stateTitle}>Unable to load civic feed</Text>
              <Text style={styles.stateSub}>
                {feedQuery.error?.response?.data?.message || 'Check your internet connection and retry.'}
              </Text>
              <PrimaryButton
                title="Retry Feed"
                onPress={() => feedQuery.refetch()}
                style={{ marginTop: 14, width: '100%' }}
              />
            </View>
          ) : (
            <View style={styles.stateCard}>
              <Ionicons name="newspaper-outline" size={34} color={COLORS.brandGreen} />
              <Text style={styles.stateTitle}>No civic posts found</Text>
              <Text style={styles.stateSub}>
                {sortBy === 'nearby'
                  ? 'No nearby civic reports within 15 km of these coordinates.'
                  : 'Try clearing filters or report the first issue in this category.'}
              </Text>
              <View style={styles.emptyActions}>
                {sortBy === 'nearby' ? (
                  <TouchableOpacity
                    style={styles.zoneBtn}
                    onPress={() => {
                      setCoords({ lat: 18.5308, lng: 73.8475 });
                      setLocationLabel('NORTH CAMPUS, PUNE');
                    }}
                  >
                    <Text style={styles.zoneBtnText}>Browse Active Municipal Zone (Pune)</Text>
                  </TouchableOpacity>
                ) : null}
                {(selectedCategory || sortBy === 'nearby') ? (
                  <TouchableOpacity
                    style={styles.clearBtn}
                    onPress={() => {
                      setSelectedCategory('');
                      setSortBy('latest');
                    }}
                  >
                    <Text style={styles.clearBtnText}>Show All Latest Posts</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          )
        }
        ListFooterComponent={
          feedQuery.isFetchingNextPage ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator size="small" color={COLORS.brandGreen} />
              <Text style={styles.footerText}>Loading more reports...</Text>
            </View>
          ) : feedQuery.hasNextPage ? (
            <TouchableOpacity style={styles.loadMoreBtn} onPress={() => feedQuery.fetchNextPage()}>
              <Text style={styles.loadMoreText}>Load more reports</Text>
            </TouchableOpacity>
          ) : items.length > 0 ? (
            <Text style={styles.endText}>You are caught up on local civic reports.</Text>
          ) : null
        }
      />

      {/* Three-Dot Options Action Sheet */}
      <Modal
        visible={Boolean(optionsIssue)}
        transparent
        animationType="slide"
        onRequestClose={() => setOptionsIssue(null)}
      >
        <TouchableOpacity
          style={styles.sheetBackdrop}
          activeOpacity={1}
          onPress={() => setOptionsIssue(null)}
        >
          <View style={styles.sheetCard}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetCode}>#{optionsIssue?.issueCode}</Text>
            <Text style={styles.sheetTitle} numberOfLines={2}>
              {optionsIssue?.title}
            </Text>

            <TouchableOpacity
              style={styles.sheetRow}
              onPress={() => {
                const target = optionsIssue;
                setOptionsIssue(null);
                navigation.navigate('IssueDetails', { issueId: target.id });
              }}
            >
              <Ionicons name="document-text-outline" size={20} color={COLORS.textPrimary} />
              <Text style={styles.sheetRowText}>Open full complaint details</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetRow}
              onPress={() => optionsIssue && handleJumpToMap(optionsIssue)}
            >
              <Ionicons name="map-outline" size={20} color={COLORS.brandGreen} />
              <Text style={styles.sheetRowText}>View location on OpenStreetMap</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetRow}
              onPress={() => {
                const target = optionsIssue;
                setOptionsIssue(null);
                handleShareIssue(target);
              }}
            >
              <Ionicons name="share-social-outline" size={20} color={COLORS.textPrimary} />
              <Text style={styles.sheetRowText}>Share complaint</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetRow}
              onPress={() => optionsIssue && handleCopyLink(optionsIssue)}
            >
              <Ionicons name="link-outline" size={20} color={COLORS.textPrimary} />
              <Text style={styles.sheetRowText}>Copy anonymized issue link</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sheetCancel} onPress={() => setOptionsIssue(null)}>
              <Text style={styles.sheetCancelText}>Close</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <FullScreenMediaModal
        visible={lightbox.visible}
        mediaUrls={lightbox.urls}
        initialIndex={lightbox.index}
        title={lightbox.title}
        issueCode={lightbox.issueCode}
        onClose={() => setLightbox((prev) => ({ ...prev, visible: false }))}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  feedContent: { paddingBottom: 28 },
  headerContainer: { paddingTop: 10, paddingBottom: 8 },
  topHeader: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 10
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandTitle: { fontSize: 25, fontWeight: '900', color: COLORS.textPrimary, letterSpacing: -0.4 },
  liveDotBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.mintSurface,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.brandGreen },
  liveBadgeText: { fontSize: 9.5, fontWeight: '800', color: COLORS.brandGreenDark, letterSpacing: 0.6 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  locationText: { fontSize: 11.5, fontWeight: '700', color: COLORS.textSecondary, flex: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  quickReportPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primaryOrange,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.pill
  },
  quickReportText: { fontSize: 12.5, fontWeight: '800', color: '#000' },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  unreadDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primaryOrange
  },
  pulseCard: {
    marginHorizontal: 16,
    backgroundColor: COLORS.darkSurface,
    borderRadius: RADIUS.lg,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  pulseStats: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pulseMetric: { alignItems: 'flex-start' },
  pulseNum: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  pulseLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '600' },
  pulseDivider: { width: 1, height: 22, backgroundColor: 'rgba(255,255,255,0.12)' },
  pulseMapLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.brandGreen,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.pill
  },
  pulseMapText: { color: '#FFF', fontSize: 11.5, fontWeight: '800' },
  chipsScroll: { paddingHorizontal: 16, gap: 8, paddingBottom: 10 },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  catChipActive: { backgroundColor: COLORS.brandGreen, borderColor: COLORS.brandGreen },
  catChipText: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  catChipTextActive: { color: '#FFF' },
  sortBar: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6
  },
  sortScroll: { gap: 6, alignItems: 'center' },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.lightBackground
  },
  sortPillActive: { backgroundColor: COLORS.accentYellow },
  sortText: { fontSize: 11.5, fontWeight: '700', color: COLORS.textSecondary },
  sortTextActive: { color: '#000' },
  totalCountText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  cardPad: { paddingHorizontal: 16 },
  skeletonCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 16,
    overflow: 'hidden'
  },
  skeletonHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  skeletonAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#E5E7EB' },
  skeletonLine: { height: 12, borderRadius: 6, backgroundColor: '#E5E7EB' },
  skeletonMedia: { height: 210, backgroundColor: '#F1F3F5' },
  stateCard: {
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  stateTitle: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary, marginTop: 10 },
  stateSub: { fontSize: 13, color: COLORS.textSecondary, textAlign: 'center', marginTop: 4, lineHeight: 19 },
  emptyActions: { marginTop: 14, gap: 8, alignItems: 'center' },
  zoneBtn: {
    backgroundColor: COLORS.mintSurface,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.pill
  },
  zoneBtnText: { color: COLORS.brandGreenDark, fontWeight: '800', fontSize: 12 },
  clearBtn: {
    backgroundColor: COLORS.primaryOrange,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: RADIUS.pill
  },
  clearBtnText: { color: '#000', fontWeight: '800', fontSize: 12 },
  footerLoader: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, paddingVertical: 14 },
  footerText: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' },
  loadMoreBtn: {
    marginHorizontal: 16,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADIUS.pill,
    paddingVertical: 11,
    alignItems: 'center'
  },
  loadMoreText: { fontSize: 13, fontWeight: '800', color: COLORS.brandGreen },
  endText: { textAlign: 'center', fontSize: 12, color: COLORS.textMuted, paddingVertical: 10 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 28
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginBottom: 14
  },
  sheetCode: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen },
  sheetTitle: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2, marginBottom: 14 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  sheetRowText: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  sheetCancel: {
    marginTop: 12,
    backgroundColor: COLORS.lightBackground,
    borderRadius: RADIUS.pill,
    paddingVertical: 12,
    alignItems: 'center'
  },
  sheetCancelText: { fontSize: 13, fontWeight: '800', color: COLORS.textSecondary }
});
