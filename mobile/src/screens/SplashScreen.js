import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADIUS } from '../theme/tokens';

export function SplashScreen({ navigation }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      // Allow manual Get Started tap or smooth auto-transition if user prefers
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topPill}>
        <Text style={styles.topPillText}>COMMUNITY REPORTING</Text>
      </View>

      <Animated.View entering={FadeInUp.duration(500)} style={styles.center}>
        <View style={styles.logoBadge}>
          <Ionicons name="chatbubble" size={44} color="#FAF8F3" />
          <View style={styles.pinDot}>
            <Ionicons name="location" size={18} color={COLORS.brandGreen} />
          </View>
        </View>
        <Text style={styles.brandTitle}>JanVaani</Text>
        <Text style={styles.subtitle}>Better places start with you.</Text>
      </Animated.View>

      <Animated.View entering={FadeInDown.duration(500)} style={styles.footer}>
        <TouchableOpacity
          style={styles.ctaButton}
          activeOpacity={0.9}
          onPress={() => navigation.replace('Welcome')}
        >
          <Text style={styles.ctaText}>Get started</Text>
          <Ionicons name="arrow-forward" size={18} color="#000" />
        </TouchableOpacity>
        <Text style={styles.footerCaption}>For your ward and your neighborhood</Text>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.darkSurface,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 32,
    paddingHorizontal: 24
  },
  topPill: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,193,35,0.28)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RADIUS.pill
  },
  topPillText: {
    color: COLORS.accentYellow,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2
  },
  center: {
    alignItems: 'center'
  },
  logoBadge: {
    width: 84,
    height: 84,
    borderRadius: 24,
    backgroundColor: COLORS.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 22
  },
  pinDot: {
    position: 'absolute',
    top: 26,
    alignItems: 'center',
    justifyContent: 'center'
  },
  brandTitle: {
    color: '#FAF8F3',
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -0.5
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 15,
    marginTop: 8
  },
  footer: {
    width: '100%',
    alignItems: 'center'
  },
  ctaButton: {
    width: '100%',
    backgroundColor: COLORS.primaryOrange,
    borderRadius: RADIUS.pill,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  ctaText: {
    color: '#000',
    fontSize: 16,
    fontWeight: '700'
  },
  footerCaption: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 14
  }
});
