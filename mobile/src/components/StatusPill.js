import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS, RADIUS, STATUS_DISPLAY } from '../theme/tokens';

export function StatusPill({ status, customLabel, style }) {
  const cfg = STATUS_DISPLAY[status] || {
    label: customLabel || status,
    bg: COLORS.lightBackground,
    text: COLORS.textSecondary
  };

  return (
    <View style={[styles.pill, { backgroundColor: cfg.bg }, style]}>
      <Text style={[styles.label, { color: cfg.text }]}>{customLabel || cfg.label}</Text>
    </View>
  );
}

export function SeverityBadge({ severity }) {
  const map = {
    CRITICAL: { label: 'CRITICAL', bg: COLORS.dangerBg, text: COLORS.dangerText },
    HIGH: { label: 'HIGH PRIORITY', bg: '#FFE7DC', text: '#C2410C' },
    MEDIUM: { label: 'MEDIUM', bg: COLORS.warningBg, text: COLORS.warningText },
    LOW: { label: 'LOW', bg: COLORS.mintSurface, text: COLORS.brandGreen }
  };
  const cfg = map[severity] || map.MEDIUM;
  return (
    <View style={[styles.pill, { backgroundColor: cfg.bg }]}>
      <Text style={[styles.label, { color: cfg.text }]}>{cfg.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    alignSelf: 'flex-start'
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2
  }
});
