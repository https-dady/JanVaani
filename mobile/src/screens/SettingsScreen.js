import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function SettingsScreen({ navigation }) {
  const { user, refreshProfile } = useAuth();
  const prefs = user?.notificationPreferences || {};
  const [push, setPush] = useState(prefs.push ?? true);
  const [whatsapp, setWhatsapp] = useState(prefs.whatsapp ?? true);
  const [sms, setSms] = useState(prefs.sms ?? false);
  const [community, setCommunity] = useState(prefs.communityUpdates ?? true);
  const [errorText, setErrorText] = useState('');

  const save = async (next) => {
    setErrorText('');
    try {
      await api.patch('/auth/me/preferences', { notificationPreferences: next });
      await refreshProfile();
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to update settings';
      setErrorText(msg);
      showAlert('Error', msg);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>App settings</Text>

        {errorText ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorText}</Text>
          </View>
        ) : null}

        <View style={styles.card}>
          {[
            { label: 'Push alerts', val: push, set: (v) => { setPush(v); save({ push: v }); } },
            { label: 'WhatsApp updates', val: whatsapp, set: (v) => { setWhatsapp(v); save({ whatsapp: v }); } },
            { label: 'SMS fallback alerts', val: sms, set: (v) => { setSms(v); save({ sms: v }); } },
            { label: 'Community hype & comment updates', val: community, set: (v) => { setCommunity(v); save({ communityUpdates: v }); } }
          ].map((item, idx) => (
            <View key={item.label} style={[styles.row, idx > 0 && styles.borderTop]}>
              <Text style={styles.rowText}>{item.label}</Text>
              <Switch
                value={item.val}
                onValueChange={item.set}
                trackColor={{ false: '#D1D5DB', true: COLORS.brandGreen }}
                thumbColor="#FFF"
              />
            </View>
          ))}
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
  card: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.xl,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 },
  borderTop: { borderTopWidth: 1, borderTopColor: '#F3F4F6' },
  rowText: { fontSize: 14, fontWeight: '600', color: COLORS.textPrimary, flex: 1 },
  errorBanner: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12
  },
  errorText: { fontSize: 13, fontWeight: '600', color: '#991B1B' }
});
