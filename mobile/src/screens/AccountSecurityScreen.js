import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api/client';
import { PrimaryButton } from '../components/PrimaryButton';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function AccountSecurityScreen({ navigation }) {
  const { user, logout, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const [appealType, setAppealType] = useState('STRIKE_APPEAL');
  const [appealReason, setAppealReason] = useState('');
  const [selectedStrikeId, setSelectedStrikeId] = useState(null);

  const isCitizen = !user?.role || user.role === 'CITIZEN';

  const statusQuery = useQuery({
    queryKey: ['my-moderation-status', user?.id],
    enabled: Boolean(isCitizen),
    queryFn: async () => {
      const res = await api.get('/moderation/my-status');
      return res.data.data;
    }
  });

  const appealMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/moderation/appeals', {
        type: appealType,
        reason: appealReason.trim(),
        strikeRecordId: selectedStrikeId || undefined
      });
      return res.data.data;
    },
    onSuccess: async () => {
      setAppealReason('');
      setSelectedStrikeId(null);
      await queryClient.invalidateQueries({ queryKey: ['my-moderation-status'] });
      await refreshProfile?.();
      showAlert('Appeal Submitted', 'Super Admin reviewers will inspect your evidence and notify you of the decision.');
    },
    onError: (err) => {
      showAlert('Appeal Error', err.response?.data?.message || 'Unable to submit appeal right now.');
    }
  });

  const modData = statusQuery.data;
  const acctStatus = modData?.accountStatus || user?.status || 'ACTIVE';
  const strikeCount = modData?.activeStrikeCount ?? user?.activeStrikeCount ?? 0;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Account security & moderation</Text>

        <View style={styles.card}>
          <Text style={styles.heading}>Mobile Authentication</Text>
          <Text style={styles.body}>
            Registered mobile: {user?.mobileNumber} ({user?.role}). Refresh tokens rotate automatically on each renewal and revoke on reuse.
          </Text>
        </View>

        {isCitizen ? (
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={[styles.heading, { marginBottom: 0 }]}>Policy Standing & Strikes</Text>
              <View
                style={{
                  backgroundColor: acctStatus === 'SUSPENDED' ? '#FEE2E2' : strikeCount > 0 ? '#FEF3C7' : '#E5F5ED',
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 999
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '800',
                    color: acctStatus === 'SUSPENDED' ? '#B91C1C' : strikeCount > 0 ? '#92400E' : '#0E7A5F'
                  }}
                >
                  {acctStatus} • {strikeCount}/{modData?.maxStrikes || 3} STRIKES
                </Text>
              </View>
            </View>

            {statusQuery.isLoading ? (
              <ActivityIndicator color={COLORS.brandGreen} style={{ marginVertical: 10 }} />
            ) : (
              <>
                {modData?.suspensionReason ? (
                  <Text style={[styles.body, { color: '#B91C1C', marginBottom: 8 }]}>
                    Suspension notice: {modData.suspensionReason}
                  </Text>
                ) : null}
                {modData?.restrictedUntil && new Date(modData.restrictedUntil) > new Date() ? (
                  <Text style={[styles.body, { color: '#92400E', marginBottom: 8 }]}>
                    Temporary cooldown active until {new Date(modData.restrictedUntil).toLocaleString()}.
                  </Text>
                ) : null}
                <Text style={styles.body}>
                  Automated AI flags never issue a strike on their own. Strikes are recorded only after a human moderator confirms a violation.
                </Text>

                {(modData?.strikes || []).map((st) => (
                  <View key={st.id} style={styles.subItem}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.textPrimary }}>
                        Strike #{st.strikeNumber} ({st.status})
                      </Text>
                      {st.issue?.issueCode ? (
                        <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.brandGreen }}>
                          {st.issue.issueCode}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.body, { marginTop: 3 }]}>{st.reason}</Text>
                    {st.status === 'ACTIVE' ? (
                      <TouchableOpacity
                        style={{ marginTop: 6 }}
                        onPress={() => {
                          setSelectedStrikeId(st.id);
                          setAppealType(acctStatus === 'SUSPENDED' ? 'SUSPENSION_APPEAL' : 'STRIKE_APPEAL');
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.brandGreen }}>
                          {selectedStrikeId === st.id ? '✓ Selected for Appeal below' : 'Contest this strike →'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))}

                {(strikeCount > 0 || acctStatus === 'SUSPENDED' || (modData?.flaggedCases || []).length > 0) ? (
                  <View style={styles.appealBox}>
                    <Text style={[styles.heading, { fontSize: 14 }]}>Submit an Appeal</Text>
                    <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                      {[
                        ['STRIKE_APPEAL', 'Strike'],
                        ['SUSPENSION_APPEAL', 'Suspension'],
                        ['FLAG_APPEAL', 'Flagged Post']
                      ].map(([code, lbl]) => (
                        <TouchableOpacity
                          key={code}
                          onPress={() => setAppealType(code)}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 999,
                            backgroundColor: appealType === code ? COLORS.brandGreen : '#F3F4F6'
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: appealType === code ? '#FFF' : COLORS.textSecondary }}>
                            {lbl}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TextInput
                      style={styles.appealInput}
                      multiline
                      placeholder="Explain why the flag/strike was mistaken or provide context (min 10 chars)..."
                      placeholderTextColor={COLORS.textMuted}
                      value={appealReason}
                      onChangeText={setAppealReason}
                    />
                    <PrimaryButton
                      title="Submit Appeal for Review"
                      loading={appealMutation.isPending}
                      onPress={() => {
                        if (appealReason.trim().length < 10) {
                          showAlert('Reason Too Short', 'Please write at least 10 characters explaining your appeal.');
                          return;
                        }
                        appealMutation.mutate();
                      }}
                    />
                  </View>
                ) : null}

                {(modData?.appeals || []).length > 0 ? (
                  <View style={{ marginTop: 10 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 6 }}>
                      Your Appeals
                    </Text>
                    {modData.appeals.map((ap) => (
                      <View key={ap.id} style={styles.subItem}>
                        <Text style={{ fontSize: 12, fontWeight: '800' }}>{ap.type} • {ap.status}</Text>
                        <Text style={styles.body}>{ap.reason}</Text>
                        {ap.decisionNote ? (
                          <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.brandGreen, marginTop: 4 }}>
                            Decision: {ap.decisionNote}
                          </Text>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            )}
          </View>
        ) : null}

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
  scroll: { padding: 18, paddingBottom: 36 },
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
  body: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 },
  subItem: {
    backgroundColor: '#FAF8F3',
    borderRadius: RADIUS.md,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  appealBox: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle
  },
  appealInput: {
    backgroundColor: '#FAF8F3',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADIUS.md,
    padding: 10,
    minHeight: 74,
    textAlignVertical: 'top',
    fontSize: 13,
    color: COLORS.textPrimary,
    marginBottom: 10
  }
});
