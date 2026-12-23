import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS, SHADOWS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function ProfileScreen({ navigation }) {
  const { user, logout, refreshProfile } = useAuth();
  const [notifEnabled, setNotifEnabled] = useState(user?.notificationPreferences?.inApp ?? true);
  const [anonDefault, setAnonDefault] = useState(user?.anonymousByDefault ?? true);

  useEffect(() => {
    refreshProfile?.();
    const unsub = navigation?.addListener?.('focus', () => {
      refreshProfile?.();
    });
    return unsub;
  }, [navigation]);

  const togglePref = async (patch) => {
    try {
      await api.patch('/auth/me/preferences', patch);
      await refreshProfile();
    } catch (err) {
      showAlert('Update Failed', err.response?.data?.message || 'Unable to save preference.');
    }
  };

  const communityName = user?.community?.ward?.name
    ? `${user.community.ward.name}, ${user.community.nagarPalika?.name || ''}`
    : 'Auto-assigned on report location';
  const isCitizen = !user?.role || user.role === 'CITIZEN';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.eyebrow}>ACCOUNT</Text>
        <Text style={styles.title}>Profile & settings</Text>

        {/* User Card */}
        <View style={[styles.profileCard, SHADOWS.card]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(user?.fullName || 'J')[0]}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.userName}>{user?.fullName || 'JanVaani Citizen'}</Text>
            <Text style={styles.userPhone}>{user?.mobileNumber}</Text>
          </View>
          <View style={styles.verifiedBadge}>
            <Text style={styles.verifiedText}>
              {isCitizen ? (user?.isVerified ? 'VERIFIED' : 'PENDING') : user?.role}
            </Text>
          </View>
        </View>

        {isCitizen && (user?.status === 'SUSPENDED' || (user?.activeStrikeCount || 0) > 0) ? (
          <TouchableOpacity
            onPress={() => navigation.navigate('AccountSecurity')}
            style={[
              styles.card,
              SHADOWS.card,
              { backgroundColor: user?.status === 'SUSPENDED' ? '#FEF2F2' : '#FFFBEB', borderColor: user?.status === 'SUSPENDED' ? '#FECACA' : '#FDE68A' }
            ]}
          >
            <Text style={{ fontSize: 13, fontWeight: '800', color: user?.status === 'SUSPENDED' ? '#B91C1C' : '#92400E' }}>
              {user?.status === 'SUSPENDED'
                ? `Account Suspended (${user?.activeStrikeCount || 3}/3 strikes)`
                : `Policy Strikes: ${user?.activeStrikeCount || 0}/3`}
            </Text>
            <Text style={{ fontSize: 12, color: '#4B5563', marginTop: 3 }}>
              Tap to view strike history or submit an appeal in Account Security →
            </Text>
          </TouchableOpacity>
        ) : null}

        {isCitizen ? (
          <>
            {/* Community Card */}
            <View style={[styles.card, SHADOWS.card]}>
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Ionicons name="location-outline" size={18} color={COLORS.brandGreen} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Your community</Text>
                  <Text style={styles.rowSub}>{communityName}</Text>
                </View>
              </View>
            </View>

            {/* Civic Impact Stats */}
            <View style={[styles.card, SHADOWS.card, { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 14 }]}>
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: COLORS.textPrimary }}>
                  {user?.stats?.totalReports ?? 0}
                </Text>
                <Text style={{ fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 }}>
                  Reports
                </Text>
              </View>
              <View style={{ width: 1, backgroundColor: '#F3F4F6' }} />
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: COLORS.brandGreen }}>
                  {user?.stats?.solvedReports ?? 0}
                </Text>
                <Text style={{ fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 }}>
                  Solved
                </Text>
              </View>
              <View style={{ width: 1, backgroundColor: '#F3F4F6' }} />
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: COLORS.primaryOrange }}>
                  {user?.stats?.hypesGiven ?? 0}
                </Text>
                <Text style={{ fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 }}>
                  Hypes given
                </Text>
              </View>
            </View>

            <Text style={styles.sectionLabel}>Preferences</Text>
            <View style={[styles.card, SHADOWS.card]}>
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Ionicons name="notifications-outline" size={18} color={COLORS.brandGreen} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Notifications</Text>
                  <Text style={styles.rowSub}>Status changes and announcements</Text>
                </View>
                <Switch
                  value={notifEnabled}
                  onValueChange={(v) => {
                    setNotifEnabled(v);
                    togglePref({ notificationPreferences: { inApp: v, push: v } });
                  }}
                  trackColor={{ false: '#D1D5DB', true: COLORS.brandGreen }}
                  thumbColor="#FFF"
                />
              </View>

              <View style={styles.divider} />

              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Ionicons name="lock-closed-outline" size={18} color={COLORS.brandGreen} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Anonymous by default</Text>
                  <Text style={styles.rowSub}>Hide your name on public & authority feeds</Text>
                </View>
                <Switch
                  value={anonDefault}
                  onValueChange={(v) => {
                    setAnonDefault(v);
                    togglePref({ anonymousByDefault: v });
                  }}
                  trackColor={{ false: '#D1D5DB', true: COLORS.brandGreen }}
                  thumbColor="#FFF"
                />
              </View>
            </View>
          </>
        ) : null}

        <Text style={styles.sectionLabel}>Account & support</Text>
        <View style={[styles.card, SHADOWS.card]}>
          {isCitizen ? (
            <>
              <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('MyIssues')}>
                <View style={styles.iconBox}>
                  <Ionicons name="list-outline" size={18} color={COLORS.brandGreen} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>My issues</Text>
                  <Text style={styles.rowSub}>Review the reports you've submitted</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
              <View style={styles.divider} />
            </>
          ) : null}

          <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('AccountSecurity')}>
            <View style={styles.iconBox}>
              <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.brandGreen} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Account security</Text>
              <Text style={styles.rowSub}>Password reset & device integrity info</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>

          <View style={styles.divider} />

          <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('PrivacySettings')}>
            <View style={styles.iconBox}>
              <Ionicons name="eye-off-outline" size={18} color={COLORS.brandGreen} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Privacy settings</Text>
              <Text style={styles.rowSub}>How JanVaani protects your real identity</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>

          <View style={styles.divider} />

          <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('Settings')}>
            <View style={styles.iconBox}>
              <Ionicons name="settings-outline" size={18} color={COLORS.brandGreen} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>App settings</Text>
              <Text style={styles.rowSub}>Notification channels & diagnostics</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>

          <View style={styles.divider} />

          <TouchableOpacity style={styles.row} onPress={logout}>
            <View style={[styles.iconBox, { backgroundColor: COLORS.dangerBg }]}>
              <Ionicons name="log-out-outline" size={18} color={COLORS.dangerText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: COLORS.dangerText }]}>Log out</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>

        <Text style={styles.version}>JanVaani • Version 1.0.0</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 18, paddingBottom: 30 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4, marginBottom: 14 },
  profileCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.brandGreen,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: { color: '#FFF', fontSize: 18, fontWeight: '800' },
  userName: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary },
  userPhone: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  verifiedBadge: {
    backgroundColor: COLORS.mintSurface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill
  },
  verifiedText: { color: COLORS.brandGreen, fontSize: 10, fontWeight: '800' },
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 14
  },
  sectionLabel: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.mintSurface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rowTitle: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  rowSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 1 },
  divider: { height: 1, backgroundColor: '#F3F4F6', marginVertical: 10 },
  version: { textAlign: 'center', fontSize: 11, color: COLORS.textMuted, marginTop: 6 }
});
