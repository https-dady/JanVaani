import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { NativeMapPanel } from '../components/NativeMapPanel';
import { StatusPill } from '../components/StatusPill';
import { CATEGORIES, COLORS, RADIUS, SHADOWS } from '../theme/tokens';

function regionToBBox(region) {
  const halfLat = (region.latitudeDelta || 0.04) / 2;
  const halfLng = (region.longitudeDelta || 0.04) / 2;
  const approxZoom = Math.round(Math.log2(360 / Math.max(region.longitudeDelta || 0.04, 0.001)));
  return {
    minLat: region.latitude - halfLat,
    maxLat: region.latitude + halfLat,
    minLng: region.longitude - halfLng,
    maxLng: region.longitude + halfLng,
    zoom: Math.max(3, Math.min(20, approxZoom))
  };
}

export function ExploreMapScreen({ navigation, route }) {
  const [region, setRegion] = useState({
    latitude: 18.5308,
    longitude: 73.8475,
    latitudeDelta: 0.045,
    longitudeDelta: 0.045
  });
  const [debouncedRegion, setDebouncedRegion] = useState(region);
  const [focusTarget, setFocusTarget] = useState(null);
  const [highlightedIssueId, setHighlightedIssueId] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSeverity, setSelectedSeverity] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedIssue, setSelectedIssue] = useState(null);

  useEffect(() => {
    const incoming = route?.params?.focusIssue;
    if (!incoming?.coordinates) return;
    const { lat, lng } = incoming.coordinates;
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;

    const nextReg = {
      latitude: Number(lat),
      longitude: Number(lng),
      latitudeDelta: 0.014,
      longitudeDelta: 0.014
    };
    setRegion(nextReg);
    setDebouncedRegion(nextReg);
    setFocusTarget({
      latitude: Number(lat),
      longitude: Number(lng),
      zoom: 15.2,
      token: route?.params?.focusedAt || Date.now()
    });
    setHighlightedIssueId(String(incoming.id));
    setSelectedIssue({
      id: String(incoming.id),
      issueCode: incoming.issueCode,
      title: incoming.title,
      addressText: incoming.addressText || incoming.ward?.name,
      status: incoming.status,
      severity: incoming.severity,
      primaryPhotoUrl: incoming.primaryPhotoUrl,
      hypeCount: incoming.hypeCount,
      categoryLabel: incoming.categoryLabel
    });
  }, [route?.params?.focusedAt, route?.params?.focusIssue]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedRegion(region), 260);
    return () => clearTimeout(t);
  }, [region]);

  const locateMe = useCallback(async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const nextReg = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        latitudeDelta: 0.035,
        longitudeDelta: 0.035
      };
      setRegion(nextReg);
      setFocusTarget({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        zoom: 14,
        token: Date.now()
      });
    } catch {
      // Keep active viewport
    }
  }, []);

  useEffect(() => {
    if (route?.params?.focusIssue) return;
    if (typeof window !== 'undefined' && window.navigator?.webdriver) return;
    locateMe();
  }, [locateMe, route?.params?.focusIssue]);

  const bbox = regionToBBox(debouncedRegion);

  const mapQuery = useQuery({
    queryKey: [
      'map-bbox',
      bbox.minLat.toFixed(3),
      bbox.minLng.toFixed(3),
      bbox.zoom,
      selectedCategory,
      selectedSeverity,
      selectedStatus,
      search
    ],
    queryFn: async () => {
      const res = await api.get('/issues/map', {
        params: {
          ...bbox,
          ...(selectedCategory ? { category: selectedCategory } : {}),
          ...(selectedSeverity ? { severity: selectedSeverity } : {}),
          ...(selectedStatus ? { status: selectedStatus } : {}),
          ...(search.trim() ? { search: search.trim() } : {})
        }
      });
      return res.data.data;
    }
  });

  const markers = mapQuery.data?.items || [];

  useEffect(() => {
    if (highlightedIssueId) {
      const match = markers.find((m) => String((m.preview || m).id) === String(highlightedIssueId));
      if (match) {
        setSelectedIssue(match.preview || match);
        return;
      }
    }
    if (markers.length === 0) {
      if (!highlightedIssueId) setSelectedIssue(null);
    } else if (!selectedIssue) {
      setSelectedIssue(markers[0].preview || markers[0]);
    }
  }, [markers, selectedIssue, highlightedIssueId]);

  const handleMarkerSelect = (m) => {
    setHighlightedIssueId(String(m.id));
    setSelectedIssue(m);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.headerPad}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>Explore</Text>
            <Text style={styles.subtitle}>OpenStreetMap + MapLibre progressive civic map</Text>
          </View>
          <TouchableOpacity style={styles.filterBtn} onPress={() => setFilterModalOpen(true)}>
            <Ionicons
              name="options-outline"
              size={20}
              color={selectedSeverity || selectedStatus ? COLORS.brandGreen : COLORS.textPrimary}
            />
          </TouchableOpacity>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search a street, landmark, or #JV code"
            placeholderTextColor={COLORS.textMuted}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          <TouchableOpacity
            style={[styles.chip, selectedCategory === '' && styles.chipActive]}
            onPress={() => setSelectedCategory('')}
          >
            <Text style={[styles.chipText, selectedCategory === '' && styles.chipTextActive]}>All issues</Text>
          </TouchableOpacity>
          {CATEGORIES.map((c) => (
            <TouchableOpacity
              key={c.code}
              style={[styles.chip, selectedCategory === c.code && styles.chipActive]}
              onPress={() => setSelectedCategory(c.code)}
            >
              <Text style={[styles.chipText, selectedCategory === c.code && styles.chipTextActive]}>
                {c.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* OpenStreetMap + MapLibre Progressive Viewport */}
      <View style={styles.mapContainer}>
        <NativeMapPanel
          region={region}
          focusTarget={focusTarget}
          highlightedIssueId={highlightedIssueId}
          onRegionChangeComplete={(nextRegion) => setRegion(nextRegion)}
          markers={markers}
          onSelectCluster={(m) => {
            const nextDelta = Math.max(0.008, region.latitudeDelta * 0.5);
            setRegion({
              latitude: m.lat,
              longitude: m.lng,
              latitudeDelta: nextDelta,
              longitudeDelta: nextDelta
            });
            setFocusTarget({
              latitude: m.lat,
              longitude: m.lng,
              zoom: Math.min(17, Math.round(Math.log2(360 / nextDelta))),
              token: Date.now()
            });
          }}
          onSelectMarker={handleMarkerSelect}
        />

        {/* Severity Legend */}
        <View style={[styles.legendCard, SHADOWS.card]}>
          {[
            { label: 'Critical', color: COLORS.severityCritical },
            { label: 'High', color: COLORS.severityHigh },
            { label: 'Medium', color: COLORS.severityMedium },
            { label: 'Low', color: COLORS.severityLow }
          ].map((l) => (
            <View key={l.label} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: l.color }]} />
              <Text style={styles.legendLabel}>{l.label}</Text>
            </View>
          ))}
        </View>

        {mapQuery.isFetching ? (
          <View style={styles.loadingPill}>
            <ActivityIndicator size="small" color={COLORS.brandGreen} />
            <Text style={styles.loadingText}>Loading area...</Text>
          </View>
        ) : null}

        {markers.length === 0 && !mapQuery.isFetching ? (
          <TouchableOpacity
            style={[styles.loadingPill, { top: 44, backgroundColor: COLORS.mintSurface }]}
            onPress={() => {
              const puneReg = {
                latitude: 18.5308,
                longitude: 73.8475,
                latitudeDelta: 0.045,
                longitudeDelta: 0.045
              };
              setRegion(puneReg);
              setDebouncedRegion(puneReg);
              setFocusTarget({ latitude: 18.5308, longitude: 73.8475, zoom: 13.5, token: Date.now() });
            }}
          >
            <Text style={[styles.loadingText, { color: COLORS.brandGreenDark }]}>Jump to Active Zone</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity style={[styles.locateBtn, SHADOWS.floating]} onPress={locateMe}>
          <Ionicons name="locate" size={20} color={COLORS.brandGreen} />
        </TouchableOpacity>
      </View>

      {/* Selected Issue Preview Card */}
      <View style={styles.previewWrap}>
        <View style={styles.previewHeaderRow}>
          <Text style={styles.previewHeading}>Selected complaint</Text>
          {highlightedIssueId ? (
            <TouchableOpacity onPress={() => setHighlightedIssueId(null)}>
              <Text style={styles.clearFocusText}>Clear highlight</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {selectedIssue ? (
          <TouchableOpacity
            style={[styles.previewCard, SHADOWS.card]}
            onPress={() => navigation.navigate('IssueDetails', { issueId: selectedIssue.id })}
            accessibilityLabel={`Open complaint details for ${selectedIssue.title}`}
          >
            {selectedIssue.primaryPhotoUrl ? (
              <Image source={{ uri: selectedIssue.primaryPhotoUrl }} style={styles.previewThumb} />
            ) : (
              <View style={styles.previewIcon}>
                <Ionicons name="pin" size={18} color={COLORS.brandGreen} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.previewTitle} numberOfLines={1}>
                {selectedIssue.title}
              </Text>
              <Text style={styles.previewSub} numberOfLines={1}>
                {selectedIssue.addressText || 'Nearby'} • #{selectedIssue.issueCode}
                {selectedIssue.hypeCount !== undefined ? ` • Hype ${selectedIssue.hypeCount}` : ''}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <StatusPill status={selectedIssue.status} />
              <Text style={styles.openPostText}>Open post →</Text>
            </View>
          </TouchableOpacity>
        ) : (
          <View style={styles.previewCard}>
            <Text style={styles.previewSub}>
              {mapQuery.isError
                ? 'Network error loading map bounds. Tap locate or retry.'
                : 'Tap any marker on the map to preview the complaint.'}
            </Text>
          </View>
        )}
      </View>

      <Modal visible={filterModalOpen} transparent animationType="slide" onRequestClose={() => setFilterModalOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: '#FFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: COLORS.textPrimary }}>Map Filters</Text>
              <TouchableOpacity onPress={() => setFilterModalOpen(false)}>
                <Ionicons name="close" size={22} color={COLORS.textPrimary} />
              </TouchableOpacity>
            </View>

            <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 8 }}>SEVERITY</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
              {['', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((sev) => (
                <TouchableOpacity
                  key={sev || 'ALL'}
                  style={[styles.chip, selectedSeverity === sev && styles.chipActive]}
                  onPress={() => setSelectedSeverity(sev)}
                >
                  <Text style={[styles.chipText, selectedSeverity === sev && styles.chipTextActive]}>
                    {sev || 'All Severities'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 8 }}>STATUS</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
              {['', 'REPORTED', 'IN_PROGRESS', 'ESCALATED', 'SOLVED'].map((st) => (
                <TouchableOpacity
                  key={st || 'ALL'}
                  style={[styles.chip, selectedStatus === st && styles.chipActive]}
                  onPress={() => setSelectedStatus(st)}
                >
                  <Text style={[styles.chipText, selectedStatus === st && styles.chipTextActive]}>
                    {st ? st.replace(/_/g, ' ') : 'All Statuses'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={[styles.chip, { flex: 1, alignItems: 'center', paddingVertical: 12 }]}
                onPress={() => {
                  setSelectedCategory('');
                  setSelectedSeverity('');
                  setSelectedStatus('');
                  setFilterModalOpen(false);
                }}
              >
                <Text style={styles.chipText}>Reset</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.chip, styles.chipActive, { flex: 1, alignItems: 'center', paddingVertical: 12 }]}
                onPress={() => setFilterModalOpen(false)}
              >
                <Text style={styles.chipTextActive}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  headerPad: { paddingHorizontal: 18, paddingTop: 10 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary },
  subtitle: { fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 },
  filterBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center'
  },
  searchBox: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 12,
    height: 42,
    gap: 8
  },
  searchInput: { flex: 1, fontSize: 14, color: COLORS.textPrimary },
  chipsRow: { paddingVertical: 10, gap: 8 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: RADIUS.pill,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  chipActive: { backgroundColor: COLORS.brandGreen, borderColor: COLORS.brandGreen },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  chipTextActive: { color: '#FFF' },
  mapContainer: {
    flex: 1,
    marginHorizontal: 18,
    borderRadius: RADIUS.xl,
    overflow: 'hidden',
    backgroundColor: '#E8ECEF',
    position: 'relative',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  legendCard: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    gap: 10
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { fontSize: 10, fontWeight: '700', color: COLORS.textPrimary },
  loadingPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: '#FFF',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  loadingText: { fontSize: 11, fontWeight: '600', color: COLORS.brandGreen },
  locateBtn: {
    position: 'absolute',
    bottom: 40,
    right: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  previewWrap: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 14 },
  previewHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6
  },
  previewHeading: { fontSize: 12, fontWeight: '800', color: COLORS.textSecondary },
  clearFocusText: { fontSize: 11.5, fontWeight: '700', color: COLORS.brandGreen },
  previewCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  previewThumb: { width: 44, height: 44, borderRadius: 10, backgroundColor: COLORS.lightBackground },
  previewIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.mintSurface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  previewTitle: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  previewSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  openPostText: { fontSize: 10.5, fontWeight: '800', color: COLORS.brandGreen }
});
