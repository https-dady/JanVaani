import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADIUS } from '../theme/tokens';

export function IssueTimelineScreen({ route, navigation }) {
  const { issue, timeline = [], escalations = [] } = route.params;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.eyebrow}>ACCOUNTABILITY LOG • #{issue.issueCode}</Text>
        <Text style={styles.title}>Tracking & Escalation Timeline</Text>

        <View style={styles.card}>
          <Text style={styles.sectionHeading}>Status History</Text>
          {timeline.map((t, i) => (
            <View key={t.id || i} style={styles.item}>
              <View style={[styles.dot, i === 0 && { backgroundColor: COLORS.brandGreen }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.status}>{t.newStatus.replace(/_/g, ' ')}</Text>
                <Text style={styles.note}>{t.publicNote}</Text>
                <Text style={styles.meta}>
                  {new Date(t.timestamp).toLocaleString()} • {t.changedByLabel}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {escalations.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionHeading}>Automatic Escalations</Text>
            {escalations.map((e, idx) => (
              <View key={e._id || idx} style={styles.item}>
                <View style={[styles.dot, { backgroundColor: COLORS.dangerText }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.status}>
                    Level {e.fromLevel} → Level {e.toLevel} ({e.targetRoleLabel})
                  </Text>
                  <Text style={styles.note}>{e.triggerReason}</Text>
                  <Text style={styles.meta}>{new Date(e.escalatedAt).toLocaleString()}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 22, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4, marginBottom: 16 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 14
  },
  sectionHeading: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 12 },
  item: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#CBD5E1', marginTop: 5 },
  status: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  note: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 }
});
