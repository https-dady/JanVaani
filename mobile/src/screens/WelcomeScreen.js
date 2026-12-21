import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '../components/PrimaryButton';
import { COLORS, RADIUS } from '../theme/tokens';

export function WelcomeScreen({ navigation }) {
  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topRow}>
          <Text style={styles.brandHeader}>JanVaani</Text>
          <TouchableOpacity onPress={() => navigation.navigate('Login')}>
            <Text style={styles.loginLink}>Log in</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.illustrationCard}>
          <View style={styles.mapGrid}>
            <View style={styles.roadHorizontal} />
            <View style={styles.roadVertical} />
            <View style={styles.buildingLeft}>
              <Ionicons name="business" size={38} color={COLORS.brandGreen} />
            </View>
            <View style={styles.buildingRight}>
              <Ionicons name="home" size={34} color={COLORS.brandGreen} />
            </View>
            <View style={styles.pinCenter}>
              <View style={styles.pinCircle}>
                <Ionicons name="checkmark" size={26} color="#FFF" />
              </View>
              <View style={styles.pinShadow} />
            </View>
          </View>
        </View>

        <Text style={styles.eyebrow}>REPORT • TRACK • RESOLVE</Text>
        <Text style={styles.headline}>Make your neighborhood better.</Text>
        <Text style={styles.body}>
          Spot something that needs fixing? Capture live evidence in minutes and track the progress from municipal routing to resolution.
        </Text>

        <View style={styles.privacyBanner}>
          <Ionicons name="lock-closed" size={16} color={COLORS.brandGreen} />
          <Text style={styles.privacyText}>Share a report without showing your name publicly</Text>
        </View>

        <PrimaryButton
          title="Create an account"
          onPress={() => navigation.navigate('CreateAccount')}
          style={{ marginTop: 18 }}
        />

        <PrimaryButton
          title="I already have an account"
          variant="outline"
          onPress={() => navigation.navigate('Login')}
          style={{ marginTop: 12 }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 20, paddingBottom: 36 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16
  },
  brandHeader: { fontSize: 18, fontWeight: '800', color: COLORS.brandGreen },
  loginLink: { fontSize: 14, fontWeight: '700', color: COLORS.brandGreen },
  illustrationCard: {
    backgroundColor: COLORS.mintSurface,
    borderRadius: RADIUS.xl,
    height: 240,
    padding: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    overflow: 'hidden'
  },
  mapGrid: {
    width: '100%',
    height: '100%',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center'
  },
  roadHorizontal: {
    position: 'absolute',
    height: 18,
    width: '110%',
    backgroundColor: '#FFFFFF',
    opacity: 0.75,
    transform: [{ rotate: '-18deg' }]
  },
  roadVertical: {
    position: 'absolute',
    width: 18,
    height: '120%',
    backgroundColor: '#FFFFFF',
    opacity: 0.75,
    transform: [{ rotate: '-18deg' }]
  },
  buildingLeft: {
    position: 'absolute',
    left: 22,
    bottom: 34,
    backgroundColor: '#CBEEDF',
    padding: 16,
    borderRadius: 14
  },
  buildingRight: {
    position: 'absolute',
    right: 22,
    bottom: 42,
    backgroundColor: '#CBEEDF',
    padding: 14,
    borderRadius: 14
  },
  pinCenter: { alignItems: 'center' },
  pinCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: COLORS.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFF'
  },
  pinShadow: {
    width: 24,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(14,122,95,0.22)',
    marginTop: 8
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.brandGreen,
    letterSpacing: 1
  },
  headline: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 8,
    lineHeight: 36
  },
  body: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 21,
    marginTop: 10
  },
  privacyBanner: {
    marginTop: 18,
    backgroundColor: COLORS.mintSurface,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  privacyText: {
    color: COLORS.brandGreenDark,
    fontSize: 13,
    fontWeight: '600',
    flex: 1
  }
});
