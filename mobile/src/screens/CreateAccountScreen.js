import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { PrimaryButton } from '../components/PrimaryButton';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function CreateAccountScreen({ navigation }) {
  const { signInWithTokens } = useAuth();
  const [step, setStep] = useState('FORM'); // FORM | OTP
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState(null);
  const [showPass, setShowPass] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async () => {
    setErrorMsg('');
    if (!fullName.trim() || !mobileNumber.trim() || password.length < 8) {
      const msg = 'Full name, mobile number, and at least an 8-character password are required.';
      setErrorMsg(msg);
      showAlert('Check Details', msg);
      return;
    }
    if (password !== confirmPassword) {
      const msg = 'Password and Confirm Password must match.';
      setErrorMsg(msg);
      showAlert('Password Mismatch', msg);
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/citizen/signup/request-otp', {
        fullName: fullName.trim(),
        mobileNumber: mobileNumber.trim(),
        password,
        confirmPassword
      });
      setOtpInfo(res.data.data);
      setStep('OTP');
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to send verification OTP.';
      setErrorMsg(msg);
      showAlert('Signup Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setErrorMsg('');
    if (!/^\d{6}$/.test(otp.trim())) {
      const msg = 'Enter the 6-digit verification code.';
      setErrorMsg(msg);
      showAlert('Invalid OTP', msg);
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/citizen/signup/verify-otp', {
        mobileNumber: otpInfo?.mobileNumber || mobileNumber.trim(),
        otp: otp.trim()
      });
      await signInWithTokens(res.data.data);
    } catch (err) {
      const msg = err.response?.data?.message || 'Incorrect or expired OTP.';
      setErrorMsg(msg);
      showAlert('Verification Failed', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => (step === 'OTP' ? setStep('FORM') : navigation.goBack())}
          >
            <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>

          <Text style={styles.eyebrow}>JANVAANI / ACCOUNT</Text>
          <Text style={styles.title}>{step === 'FORM' ? 'Create your account' : 'Verify mobile number'}</Text>
          <Text style={styles.subtitle}>
            {step === 'FORM'
              ? 'Join your community and help get local issues fixed.'
              : `Enter the 6-digit OTP sent to ${otpInfo?.mobileNumber || mobileNumber} via ${otpInfo?.channel || 'SMS'}.`}
          </Text>

          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={COLORS.dangerText} />
              <Text style={styles.errorBannerText}>{errorMsg}</Text>
            </View>
          ) : null}

          {step === 'FORM' ? (
            <>
              <Text style={styles.label}>Full name</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="person-outline" size={18} color={COLORS.textMuted} />
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Maya Rao"
                  placeholderTextColor={COLORS.textMuted}
                  value={fullName}
                  onChangeText={setFullName}
                />
              </View>

              <Text style={styles.label}>Mobile number</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="call-outline" size={18} color={COLORS.textMuted} />
                <TextInput
                  style={styles.input}
                  placeholder="+91 98765 43210"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="phone-pad"
                  value={mobileNumber}
                  onChangeText={setMobileNumber}
                />
              </View>

              <Text style={styles.label}>Password</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="lock-closed-outline" size={18} color={COLORS.textMuted} />
                <TextInput
                  style={styles.input}
                  placeholder="At least 8 characters"
                  placeholderTextColor={COLORS.textMuted}
                  secureTextEntry={!showPass}
                  value={password}
                  onChangeText={setPassword}
                />
                <TouchableOpacity onPress={() => setShowPass((v) => !v)}>
                  <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Confirm password</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.textMuted} />
                <TextInput
                  style={styles.input}
                  placeholder="Re-enter password"
                  placeholderTextColor={COLORS.textMuted}
                  secureTextEntry={!showPass}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                />
              </View>

              <View style={styles.privacyCard}>
                <Ionicons name="lock-closed" size={16} color={COLORS.brandGreen} />
                <Text style={styles.privacyText}>
                  Your public posts always display "JanVaani User". Personal identity is never shown to citizens or authorities.
                </Text>
              </View>

              <PrimaryButton
                title="Create account"
                onPress={handleRequestOtp}
                loading={loading}
                style={{ marginTop: 18 }}
              />

              <View style={styles.bottomRow}>
                <Text style={styles.bottomMuted}>Already registered? </Text>
                <TouchableOpacity onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.bottomLink}>Log in</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              {otpInfo?.devPreviewOtp ? (
                <View style={styles.devOtpBanner}>
                  <Ionicons name="information-circle" size={18} color={COLORS.warningText} />
                  <Text style={styles.devOtpText}>
                    Dev mode (WhatsApp/SMS gateway not configured): OTP is {otpInfo.devPreviewOtp}
                  </Text>
                </View>
              ) : null}

              <Text style={styles.label}>6-digit verification OTP</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="keypad-outline" size={18} color={COLORS.textMuted} />
                <TextInput
                  style={[styles.input, { letterSpacing: 4, fontWeight: '700' }]}
                  placeholder="123456"
                  keyboardType="number-pad"
                  maxLength={6}
                  value={otp}
                  onChangeText={setOtp}
                />
              </View>

              <PrimaryButton
                title="Verify & Finish"
                onPress={handleVerifyOtp}
                loading={loading}
                style={{ marginTop: 20 }}
              />

              <TouchableOpacity style={styles.resendBtn} onPress={handleRequestOtp}>
                <Text style={styles.bottomLink}>Resend OTP</Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  scroll: { padding: 20, paddingBottom: 40 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 28, fontWeight: '800', color: COLORS.textPrimary, marginTop: 6 },
  subtitle: { fontSize: 14, color: COLORS.textSecondary, marginTop: 6, marginBottom: 16 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, marginTop: 12, marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 14,
    height: 50,
    gap: 10
  },
  input: { flex: 1, fontSize: 15, color: COLORS.textPrimary },
  privacyCard: {
    marginTop: 16,
    backgroundColor: COLORS.mintSurface,
    borderRadius: RADIUS.md,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  privacyText: { flex: 1, fontSize: 12, color: COLORS.brandGreenDark, lineHeight: 17, fontWeight: '600' },
  bottomRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 18 },
  bottomMuted: { color: COLORS.textSecondary, fontSize: 14 },
  bottomLink: { color: COLORS.brandGreen, fontWeight: '700', fontSize: 14 },
  resendBtn: { alignSelf: 'center', marginTop: 16 },
  devOtpBanner: {
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.md,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12
  },
  devOtpText: { color: COLORS.warningText, fontSize: 12, fontWeight: '700', flex: 1 },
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
