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

export function LoginScreen({ navigation }) {
  const { signInWithTokens } = useAuth();
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setErrorMsg('');
    if (!mobileNumber.trim() || !password) {
      const msg = 'Please enter your registered mobile number and password.';
      setErrorMsg(msg);
      showAlert('Missing Fields', msg);
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/login', {
        mobileNumber: mobileNumber.trim(),
        password
      });
      await signInWithTokens(res.data.data);
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to log in. Check your credentials.';
      setErrorMsg(msg);
      showAlert('Login Failed', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>

          <Text style={styles.eyebrow}>JANVAANI / ACCOUNT</Text>
          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.subtitle}>Log in with your mobile number to report issues and track updates.</Text>

          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={COLORS.dangerText} />
              <Text style={styles.errorBannerText}>{errorMsg}</Text>
            </View>
          ) : null}

          <Text style={styles.label}>Mobile number</Text>
          <View style={styles.inputWrap}>
            <Ionicons name="call-outline" size={18} color={COLORS.textMuted} />
            <TextInput
              style={styles.input}
              placeholder="+91 98765 43210"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="phone-pad"
              autoCapitalize="none"
              value={mobileNumber}
              onChangeText={setMobileNumber}
            />
          </View>

          <Text style={styles.label}>Password</Text>
          <View style={styles.inputWrap}>
            <Ionicons name="lock-closed-outline" size={18} color={COLORS.textMuted} />
            <TextInput
              style={styles.input}
              placeholder="Enter your password"
              placeholderTextColor={COLORS.textMuted}
              secureTextEntry={!showPass}
              value={password}
              onChangeText={setPassword}
            />
            <TouchableOpacity onPress={() => setShowPass((v) => !v)}>
              <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.forgotWrap}
            onPress={() => navigation.navigate('ForgotPassword')}
          >
            <Text style={styles.forgotText}>Forgot password?</Text>
          </TouchableOpacity>

          <PrimaryButton title="Log in" onPress={handleLogin} loading={loading} style={{ marginTop: 18 }} />

          <View style={styles.bottomRow}>
            <Text style={styles.bottomMuted}>New to JanVaani? </Text>
            <TouchableOpacity onPress={() => navigation.navigate('CreateAccount')}>
              <Text style={styles.bottomLink}>Sign up</Text>
            </TouchableOpacity>
          </View>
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
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  eyebrow: { fontSize: 11, fontWeight: '800', color: COLORS.brandGreen, letterSpacing: 1 },
  title: { fontSize: 28, fontWeight: '800', color: COLORS.textPrimary, marginTop: 6 },
  subtitle: { fontSize: 14, color: COLORS.textSecondary, marginTop: 6, marginBottom: 20 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, marginTop: 14, marginBottom: 6 },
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
  forgotWrap: { alignSelf: 'flex-end', marginTop: 10 },
  forgotText: { color: COLORS.brandGreen, fontWeight: '700', fontSize: 13 },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 22
  },
  bottomMuted: { color: COLORS.textSecondary, fontSize: 14 },
  bottomLink: { color: COLORS.brandGreen, fontWeight: '700', fontSize: 14 },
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
