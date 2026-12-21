import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADIUS } from '../theme/tokens';

export function PrivacySettingsScreen({ navigation }) {
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Privacy & Identity Protection</Text>

        <View style={styles.mintCard}>
          <Ionicons name="shield-checkmark" size={24} color={COLORS.brandGreen} />
          <Text style={styles.mintTitle}>Public Identity: JanVaani User</Text>
          <Text style={styles.mintBody}>
            Your full name and mobile number are stored in a strictly isolated collection and are never exposed on the public feed, map, social media escalations, or municipal authority dashboards.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.heading}>Who can access your real identity?</Text>
          <Text style={styles.body}>
            • Other citizens: Never (always displayed as "JanVaani User").{'\n'}
            • Ward, Block & Nagar Palika Authorities: Never.{'\n'}
            • Super Admin: Restricted, reason-mandatory, and logged in an immutable security Audit Log.
          </Text>
        </View>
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
  title: { fontSize: 24, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 16 },
  mintCard: {
    backgroundColor: COLORS.mintSurface,
    borderRadius: RADIUS.xl,
    padding: 18,
    marginBottom: 14
  },
  mintTitle: { fontSize: 16, fontWeight: '800', color: COLORS.brandGreenDark, marginTop: 10 },
  mintBody: { fontSize: 13, color: COLORS.brandGreenDark, lineHeight: 19, marginTop: 6 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  heading: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 8 },
  body: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 21 }
});
