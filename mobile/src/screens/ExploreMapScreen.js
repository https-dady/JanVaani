import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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

export function ExploreMapScreen({ navigation }) {
  const [region, setRegion] = useState({
    latitude: 18.5308,
    longitude: 73.8475,
    latitudeDelta: 0.045,
    longitudeDelta: 0.045
  });
  const [debouncedRegion, setDebouncedRegion] = useState(region);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSeverity, setSelectedSeverity] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedIssue, setSelectedIssue] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedRegion(region), 300);
    return () => clearTimeout(t);
  }, [region]);

  const locateMe = useCallback(async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setRegion((prev) => ({
        ...prev,
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude
      }));
    } catch {
      // Keep current viewport
    }
  }, []);

  useEffect(() => {
    // Only auto-center on native devices where physical GPS is meaningful; keep default active zone if empty
    if (typeof window !== 'undefined' && window.navigator?.webdriver) return;
    locateMe();
  }, [locateMe]);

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
    if (markers.length === 0) {
      setSelectedIssue(null);
    } else if (!selectedIssue) {
      const first = markers[0].preview || markers[0];
      setSelectedIssue(first);
    }
  }, [markers, selectedIssue]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.headerPad}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>Explore</Text>
            <Text style={styles.subtitle}>Find and support issues inside this map view.</Text>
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
            placeholder="Search a street or landmark"
            placeholderTextColor={COLORS.textMuted}
            value={search}
            onChangeText={setSearch}
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          <TouchableOpacity
            style={[styles.chip, selectedCategory === '' && styles.chipActive]}
            onPress={() => setSelectedCategory('')}
          >
            <Text style={[styles.chipText, selectedCategory === '' && styles.chipTextActive]}>All issues</Text>
          </TouchableOpacity>
          {CATEGORIES.slice(0, 6).map((c) => (
            <TouchableOpacity
              key={c.code}
              style={[styles.chip, selectedCategory === c.code && styles.chipActive]}
              onPress={() => setSelectedCategory(c.code)}
            >
              <Text style={[styles.chipText, selectedCategory === c.code && styles.chipTextActive]}>{c.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Progressive Geographical Map */}
      <View style={styles.mapContainer}>
        <NativeMapPanel
          region={region}
          onRegionChangeComplete={(nextRegion) => setRegion(nextRegion)}
          markers={markers}
          onSelectCluster={(m) =>
            setRegion({
              latitude: m.lat,
              longitude: m.lng,
              latitudeDelta: Math.max(0.008, region.latitudeDelta * 0.5),
              longitudeDelta: Math.max(0.008, region.longitudeDelta * 0.5)
            })
          }
          onSelectMarker={(m) => setSelectedIssue(m)}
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
            onPress={() =>
              setRegion({
                latitude: 18.5308,
                longitude: 73.8475,
                latitudeDelta: 0.045,
                longitudeDelta: 0.045
              })
            }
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
        <Text style={styles.previewHeading}>Selected issue</Text>
        {selectedIssue ? (
          <TouchableOpacity
            style={[styles.previewCard, SHADOWS.card]}
            onPress={() => navigation.navigate('IssueDetails', { issueId: selectedIssue.id })}
          >
            <View style={styles.previewIcon}>
              <Ionicons name="pin" size={18} color={COLORS.brandGreen} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.previewTitle} numberOfLines={1}>
                {selectedIssue.title}
              </Text>
              <Text style={styles.previewSub} numberOfLines={1}>
                {selectedIssue.addressText || 'Nearby'} • {selectedIssue.issueCode}
              </Text>
            </View>
            <StatusPill status={selectedIssue.status} />
          </TouchableOpacity>
        ) : (
          <View style={styles.previewCard}>
            <Text style={styles.previewSub}>
              {mapQuery.isError
                ? 'Network error loading map bounds. Tap locate or retry.'
                : 'Tap any marker on the map to preview the issue.'}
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
  subtitle: { fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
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
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 12,
    height: 44,
    gap: 8
  },
  searchInput: { flex: 1, fontSize: 14, color: COLORS.textPrimary },
  chipsRow: { paddingVertical: 12, gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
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
  markerPin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFF'
  },
  markerPinText: { color: '#FFF', fontSize: 12, fontWeight: '800' },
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
    bottom: 12,
    right: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  webMapFallback: { flex: 1, padding: 14, paddingTop: 48 },
  fallbackTitle: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, marginBottom: 8 },
  fallbackPinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF',
    padding: 10,
    borderRadius: RADIUS.md,
    marginBottom: 6
  },
  previewWrap: { paddingHorizontal: 18, paddingVertical: 12 },
  previewHeading: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 8 },
  previewCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  previewIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.mintSurface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  previewTitle: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  previewSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 }
});
