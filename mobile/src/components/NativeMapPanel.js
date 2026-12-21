import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS, RADIUS } from '../theme/tokens';

export function NativeMapPanel({ markers, onSelectCluster, onSelectMarker }) {
  return (
    <View style={styles.webMapFallback}>
      <Text style={styles.fallbackTitle}>
        Progressive Map Viewport ({markers.length} items in current boundary)
      </Text>
      <ScrollView style={{ width: '100%' }}>
        {markers.map((m) => (
          <TouchableOpacity
            key={m.id}
            style={styles.fallbackPinRow}
            onPress={() => {
              if (m.type === 'cluster') onSelectCluster(m);
              else onSelectMarker(m.preview || m);
            }}
          >
            <View style={[styles.legendDot, { backgroundColor: m.color }]} />
            <Text style={{ flex: 1, fontWeight: '600', color: COLORS.textPrimary }}>
              {m.type === 'cluster' ? `Cluster (${m.count} issues)` : m.title}
            </Text>
            <Text style={{ fontSize: 11, color: COLORS.textSecondary }}>{m.severity}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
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
  legendDot: { width: 8, height: 8, borderRadius: 4 }
});
