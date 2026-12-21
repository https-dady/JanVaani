import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { PrimaryButton } from '../components/PrimaryButton';
import { COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function ForgotPasswordScreen({ navigation }) {
  const [step, setStep] = useState('REQUEST'); // REQUEST | RESET
  const [mobileNumber, setMobileNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [devPreview, setDevPreview] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async () => {
    setErrorMsg('');
    if (!mobileNumber.trim()) {
      const msg = 'Enter your registered mobile number.';
      setErrorMsg(msg);
      showAlert('Required', msg);
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password/request-otp', {
        mobileNumber: mobileNumber.trim()
      });
      setDevPreview(res.data.data?.devPreviewOtp || null);
      setStep('RESET');
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to dispatch OTP.';
      setErrorMsg(msg);
      showAlert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    setErrorMsg('');
    if (newPassword.length < 8 || newPassword !== confirmPassword) {
      const msg = 'Passwords must match and be at least 8 characters.';
      setErrorMsg(msg);
      showAlert('Invalid Password', msg);
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/forgot-password/reset', {
        mobileNumber: mobileNumber.trim(),
        otp: otp.trim(),
        newPassword,
        confirmPassword
      });
      showAlert('Password Reset', 'Your password has been updated and prior sessions revoked.');
      navigation.replace('Login');
    } catch (err) {
      const msg = err.response?.data?.message || 'Check OTP and try again.';
      setErrorMsg(msg);
      showAlert('Reset Failed', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.eyebrow}>JANVAANI / SECURITY</Text>
        <Text style={styles.title}>Reset password</Text>
        <Text style={styles.subtitle}>
          {step === 'REQUEST'
            ? 'Verify your registered mobile number via WhatsApp or SMS OTP.'
            : 'Enter the 6-digit OTP and choose a new password.'}
        </Text>

        {errorMsg ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={16} color={COLORS.dangerText} />
            <Text style={styles.errorBannerText}>{errorMsg}</Text>
          </View>
        ) : null}

        {step === 'REQUEST' ? (
          <>
            <Text style={styles.label}>Mobile number</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="call-outline" size={18} color={COLORS.textMuted} />
              <TextInput
                style={styles.input}
                placeholder="+91 98765 43210"
                keyboardType="phone-pad"
                value={mobileNumber}
                onChangeText={setMobileNumber}
              />
            </View>
            <PrimaryButton title="Send OTP" onPress={handleRequestOtp} loading={loading} style={{ marginTop: 18 }} />
          </>
        ) : (
          <>
            {devPreview ? (
              <View style={styles.devBanner}>
                <Text style={styles.devText}>Dev mode OTP: {devPreview}</Text>
              </View>
            ) : null}
            <Text style={styles.label}>OTP Code</Text>
            <View style={styles.inputWrap}>
              <TextInput
                style={styles.input}
                placeholder="6-digit OTP"
                keyboardType="number-pad"
                maxLength={6}
                value={otp}
                onChangeText={setOtp}
              />
            </View>
            <Text style={styles.label}>New password</Text>
            <View style={styles.inputWrap}>
              <TextInput
                style={styles.input}
                placeholder="At least 8 characters"
                secureTextEntry
                value={newPassword}
                onChangeText={setNewPassword}
              />
            </View>
            <Text style={styles.label}>Confirm new password</Text>
            <View style={styles.inputWrap}>
              <TextInput
                style={styles.input}
                placeholder="Confirm password"
                secureTextEntry
                value={confirmPassword}
                onChangeText={setConfirmPassword}
              />
            </View>
            <PrimaryButton title="Update password" onPress={handleReset} loading={loading} style={{ marginTop: 18 }} />
          </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 20 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 28, fontWeight: '800', color: COLORS.textPrimary, marginTop: 6 },
  subtitle: { fontSize: 14, color: COLORS.textSecondary, marginTop: 6, marginBottom: 18 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, marginTop: 12, marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 14,
    height: 50,
    gap: 10
  },
  input: { flex: 1, fontSize: 15, color: COLORS.textPrimary },
  devBanner: { backgroundColor: COLORS.warningBg, borderRadius: RADIUS.md, padding: 12, marginBottom: 10 },
  devText: { color: COLORS.warningText, fontWeight: '700', fontSize: 13 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderRadius: RADIUS.md,
    padding: 12,
    marginBottom: 12
  },
  errorBannerText: { color: COLORS.dangerText, fontSize: 12, fontWeight: '700', flex: 1 }
});
