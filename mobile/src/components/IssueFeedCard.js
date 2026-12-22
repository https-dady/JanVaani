import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { StatusPill } from './StatusPill';
import { CATEGORIES, COLORS, RADIUS, SHADOWS } from '../theme/tokens';

function formatRelativeTime(iso) {
  if (!iso) return 'Recently';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function formatDistanceBadge(meters) {
  if (meters === null || meters === undefined) return null;
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function FeedMediaSlide({ uri, height, onPress }) {
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);

  return (
    <TouchableOpacity
      activeOpacity={0.95}
      onPress={onPress}
      style={[styles.mediaSlide, { height }]}
      accessibilityLabel="View full screen issue photo"
    >
      {loading && !errored ? (
        <View style={styles.mediaPlaceholder}>
          <ActivityIndicator size="small" color={COLORS.brandGreen} />
        </View>
      ) : null}

      {errored ? (
        <View style={styles.mediaPlaceholder}>
          <Ionicons name="image-outline" size={32} color={COLORS.textMuted} />
          <Text style={styles.placeholderText}>Photo evidence unavailable</Text>
        </View>
      ) : (
        <Image
          source={{ uri }}
          style={styles.mediaImage}
          resizeMode="cover"
          onLoadStart={() => {
            setLoading(true);
            setErrored(false);
          }}
          onLoadEnd={() => setLoading(false)}
          onError={() => {
            setLoading(false);
            setErrored(true);
          }}
        />
      )}
    </TouchableOpacity>
  );
}

export function IssueFeedCard({
  issue,
  onOpenDetails,
  onToggleHype,
  onOpenComments,
  onShareIssue,
  onViewOnMap,
  onOpenOptions,
  onOpenFullscreenMedia
}) {
  const [expanded, setExpanded] = useState(false);
  const [mediaWidth, setMediaWidth] = useState(320);
  const [activeSlide, setActiveSlide] = useState(0);

  const mediaUrls = Array.isArray(issue.mediaUrls) && issue.mediaUrls.length
    ? issue.mediaUrls
    : issue.primaryPhotoUrl
      ? [issue.primaryPhotoUrl]
      : [];

  const localityText =
    issue.addressText || issue.ward?.name || issue.block?.name || 'Local Municipal Ward';
  const distText = formatDistanceBadge(issue.distanceMeters);
  const reporterName = issue.reporter?.displayName || 'JanVaani User';
  const initials = issue.reporter?.avatarInitials || 'JV';
  const avatarBg = issue.reporter?.avatarColor || COLORS.brandGreen;
  const catMeta = CATEGORIES.find((c) => c.code === issue.category);
  const desc = issue.description || '';
  const needsExpand = desc.length > 125;
  const slideHeight = Math.round(mediaWidth * 0.72);

  return (
    <View style={[styles.card, SHADOWS.card]} testID={`feed-card-${issue.issueCode || issue.id}`}>
      {/* A. Post Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.authorBlock}
          onPress={() => onOpenDetails?.(issue)}
          activeOpacity={0.85}
        >
          <View style={[styles.avatarRing, issue.isOwnReport && styles.avatarRingOwn]}>
            <View style={[styles.avatarCircle, { backgroundColor: avatarBg }]}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <View style={styles.nameRow}>
              <Text style={styles.username} numberOfLines={1}>
                {reporterName}
              </Text>
              {issue.isOwnReport ? (
                <View style={styles.youTag}>
                  <Text style={styles.youTagText}>You</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.localityRow}>
              <Ionicons name="location-outline" size={12} color={COLORS.brandGreen} />
              <Text style={styles.localityText} numberOfLines={1}>
                {localityText}
                {distText ? ` • ${distText}` : ''}
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        <View style={styles.headerRight}>
          <StatusPill status={issue.status} />
          <TouchableOpacity
            style={styles.moreBtn}
            onPress={() => onOpenOptions?.(issue)}
            accessibilityLabel={`Options for ${issue.title}`}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={COLORS.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* B. Complaint Media Carousel (Real Citizen Evidence Only) */}
      {mediaUrls.length > 0 ? (
        <View
          style={styles.mediaWrap}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - mediaWidth) > 2) setMediaWidth(w);
          }}
        >
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(mediaWidth, 1));
              setActiveSlide(Math.max(0, Math.min(mediaUrls.length - 1, idx)));
            }}
          >
            {mediaUrls.map((uri, idx) => (
              <View key={`${uri}-${idx}`} style={{ width: mediaWidth }}>
                <FeedMediaSlide
                  uri={uri}
                  height={slideHeight}
                  onPress={() => onOpenFullscreenMedia?.(mediaUrls, idx, issue)}
                />
              </View>
            ))}
          </ScrollView>

          <View style={styles.mediaCategoryBadge} pointerEvents="none">
            <Ionicons name={catMeta?.icon || 'alert-circle-outline'} size={12} color="#FFF" />
            <Text style={styles.mediaCategoryText}>{issue.categoryLabel}</Text>
          </View>

          {mediaUrls.length > 1 ? (
            <View style={styles.carouselCounter} pointerEvents="none">
              <Text style={styles.carouselCounterText}>
                {activeSlide + 1}/{mediaUrls.length}
              </Text>
            </View>
          ) : null}

          {mediaUrls.length > 1 ? (
            <View style={styles.dotsRow} pointerEvents="none">
              {mediaUrls.map((_, idx) => (
                <View key={idx} style={[styles.dot, idx === activeSlide && styles.dotActive]} />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* C. Social Interaction Bar */}
      <View style={styles.actionBar}>
        <View style={styles.actionLeft}>
          <TouchableOpacity
            style={[styles.actionBtn, issue.isHypedByViewer && styles.hypeBtnActive]}
            onPress={() => onToggleHype?.(issue)}
            accessibilityLabel={`Hype ${issue.title}`}
          >
            <Ionicons
              name={issue.isHypedByViewer ? 'flame' : 'flame-outline'}
              size={20}
              color={issue.isHypedByViewer ? '#FFF' : COLORS.primaryOrange}
            />
            <Text style={[styles.actionCount, issue.isHypedByViewer && { color: '#FFF' }]}>
              Hype {issue.hypeCount ?? 0}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => onOpenComments?.(issue)}
            accessibilityLabel={`Comments for ${issue.title}`}
          >
            <Ionicons name="chatbubble-outline" size={18} color={COLORS.textPrimary} />
            <Text style={styles.actionCount}>{issue.commentCount ?? 0}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => onShareIssue?.(issue)}
            accessibilityLabel={`Share ${issue.title}`}
          >
            <Ionicons name="share-social-outline" size={18} color={COLORS.textPrimary} />
            <Text style={styles.actionCount}>{issue.shareCount ?? 0}</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.mapJumpBtn}
          onPress={() => onViewOnMap?.(issue)}
          accessibilityLabel={`View ${issue.title} on map`}
        >
          <Ionicons name="map-outline" size={15} color={COLORS.brandGreen} />
          <Text style={styles.mapJumpText}>Map</Text>
        </TouchableOpacity>
      </View>

      {/* D & E. Engagement Summary + Complaint Content */}
      <View style={styles.bodyPad}>
        <View style={styles.metaStrip}>
          <Text style={styles.engagementText}>
            {issue.hypeCount || 0} {issue.hypeCount === 1 ? 'neighbor hyped' : 'neighbors hyped'} •{' '}
            {issue.commentCount || 0} {issue.commentCount === 1 ? 'comment' : 'comments'}
          </Text>
          <Text style={styles.timestampText}>{formatRelativeTime(issue.createdAt)}</Text>
        </View>

        <TouchableOpacity onPress={() => onOpenDetails?.(issue)} activeOpacity={0.8}>
          <Text style={styles.issueTitle}>{issue.title}</Text>
        </TouchableOpacity>

        <Text style={styles.description} numberOfLines={expanded || !needsExpand ? undefined : 3}>
          {desc}
        </Text>

        {needsExpand ? (
          <TouchableOpacity onPress={() => setExpanded((v) => !v)} style={styles.readMoreBtn}>
            <Text style={styles.readMoreText}>{expanded ? 'Show less' : 'Read more'}</Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.footerTags}>
          {mediaUrls.length === 0 ? (
            <View style={styles.catChip}>
              <Ionicons name={catMeta?.icon || 'alert-circle-outline'} size={12} color={COLORS.brandGreen} />
              <Text style={styles.catChipText}>{issue.categoryLabel}</Text>
            </View>
          ) : null}
          <View style={styles.codeChip}>
            <Text style={styles.codeChipText}>#{issue.issueCode}</Text>
          </View>
          <TouchableOpacity onPress={() => onOpenComments?.(issue)} style={{ flex: 1 }}>
            <Text style={styles.commentPrompt} numberOfLines={1}>
              {issue.commentCount > 0
                ? `View discussion (${issue.commentCount})...`
                : 'Add a community comment...'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 16,
    overflow: 'hidden'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8
  },
  authorBlock: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  avatarRing: {
    width: 40,
    height: 40,
    borderRadius: 20,
    padding: 2,
    borderWidth: 1.5,
    borderColor: COLORS.brandGreen,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarRingOwn: { borderColor: COLORS.primaryOrange },
  avatarCircle: {
    width: '100%',
    height: '100%',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarInitials: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  username: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  youTag: {
    backgroundColor: COLORS.mintSurface,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.pill
  },
  youTagText: { fontSize: 10, fontWeight: '800', color: COLORS.brandGreenDark },
  localityRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  localityText: { fontSize: 11.5, color: COLORS.textSecondary, fontWeight: '500', flex: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  moreBtn: { padding: 4 },
  mediaWrap: { position: 'relative', backgroundColor: COLORS.lightBackground },
  mediaSlide: { width: '100%', backgroundColor: COLORS.lightBackground },
  mediaImage: { width: '100%', height: '100%' },
  mediaPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lightBackground,
    gap: 6
  },
  placeholderText: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  mediaCategoryBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(20, 30, 43, 0.82)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  mediaCategoryText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  carouselCounter: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.pill
  },
  carouselCounterText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  dotsRow: {
    position: 'absolute',
    bottom: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 5
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.5)' },
  dotActive: { width: 14, backgroundColor: COLORS.primaryOrange },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  actionLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    minHeight: 36,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.lightBackground
  },
  hypeBtnActive: { backgroundColor: COLORS.primaryOrange },
  actionCount: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  mapJumpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.mintSurface
  },
  mapJumpText: { fontSize: 12, fontWeight: '800', color: COLORS.brandGreenDark },
  bodyPad: { paddingHorizontal: 14, paddingBottom: 14, paddingTop: 4 },
  metaStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6
  },
  engagementText: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  timestampText: { fontSize: 11.5, color: COLORS.textMuted, fontWeight: '600' },
  issueTitle: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary, lineHeight: 22 },
  description: { fontSize: 13.5, color: COLORS.textSecondary, lineHeight: 19.5, marginTop: 4 },
  readMoreBtn: { marginTop: 4, alignSelf: 'flex-start' },
  readMoreText: { fontSize: 12.5, fontWeight: '700', color: COLORS.brandGreen },
  footerTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.mintSurface,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.pill
  },
  catChipText: { fontSize: 11, fontWeight: '700', color: COLORS.brandGreenDark },
  codeChip: {
    backgroundColor: COLORS.lightBackground,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.sm
  },
  codeChipText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  commentPrompt: { fontSize: 12, color: COLORS.textMuted, fontWeight: '500' }
});
