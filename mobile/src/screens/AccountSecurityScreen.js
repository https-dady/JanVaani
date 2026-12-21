import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '../components/PrimaryButton';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS } from '../theme/tokens';

export function AccountSecurityScreen({ navigation }) {
  const { user, logout } = useAuth();

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Account security</Text>

        <View style={styles.card}>
          <Text style={styles.heading}>Mobile Authentication</Text>
          <Text style={styles.body}>
            Registered mobile: {user?.mobileNumber}. Refresh tokens rotate automatically on each renewal and revoke on reuse.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.heading}>GPS & Device Integrity</Text>
          <Text style={styles.body}>
            JanVaani evaluates live camera capture timestamps, mock-location signals, emulator checks, and Play Integrity where supported. Please keep Developer Options mock locations disabled when submitting evidence.
          </Text>
        </View>

        <PrimaryButton
          title="Sign Out of Current Session"
          variant="dark"
          onPress={logout}
        />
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
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 14
  },
  heading: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 6 },
  body: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 }
});
