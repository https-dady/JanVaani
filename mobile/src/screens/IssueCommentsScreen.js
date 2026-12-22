import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import {
  ActivityIndicator,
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
import { COLORS, RADIUS } from '../theme/tokens';
import { showAlert } from '../utils/alerts';

export function IssueCommentsScreen({ route, navigation }) {
  const { issueId, issueTitle } = route.params;
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editingId, setEditingId] = useState(null);

  const query = useQuery({
    queryKey: ['issue-detail', issueId],
    queryFn: async () => (await api.get(`/issues/${issueId}`)).data.data
  });

  const addMutation = useMutation({
    mutationFn: async () => {
      if (editingId) {
        return api.patch(`/issues/comments/${editingId}`, { body: text.trim() });
      }
      return api.post(`/issues/${issueId}/comments`, {
        body: text.trim(),
        parentCommentId: replyTo?.id || null
      });
    },
    onSuccess: () => {
      setText('');
      setReplyTo(null);
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ['issue-detail', issueId] });
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
    },
    onError: (err) => showAlert('Error', err.response?.data?.message || 'Failed to save comment.')
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId) => api.delete(`/issues/comments/${commentId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['issue-detail', issueId] });
      queryClient.invalidateQueries({ queryKey: ['social-feed'] });
    },
    onError: (err) => showAlert('Error', err.response?.data?.message || 'Failed to delete comment.')
  });

  const comments = query.data?.comments || [];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Community Discussion</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {issueTitle}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        {query.isLoading ? (
          <ActivityIndicator color={COLORS.brandGreen} style={{ marginTop: 24 }} />
        ) : query.isError ? (
          <TouchableOpacity onPress={() => query.refetch()}>
            <Text style={[styles.empty, { color: COLORS.brandGreen, fontWeight: '700' }]}>
              Failed to load comments. Tap to retry.
            </Text>
          </TouchableOpacity>
        ) : comments.length === 0 ? (
          <Text style={styles.empty}>No comments yet. Start the civic conversation.</Text>
        ) : (
          comments.map((c) => (
            <View
              key={c.id}
              style={[styles.commentCard, c.parentCommentId && styles.replyCard]}
            >
              <View style={styles.cHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: c.authorAvatarColor || COLORS.brandGreen,
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <Text style={{ color: '#FFF', fontSize: 10, fontWeight: '800' }}>
                      {c.authorAvatarInitials || 'JV'}
                    </Text>
                  </View>
                  <Text style={styles.author}>{c.authorDisplayName}</Text>
                </View>
                <Text style={styles.time}>
                  {new Date(c.createdAt).toLocaleString()} {c.isEdited ? '(edited)' : ''}
                </Text>
              </View>
              <Text style={styles.body}>{c.body}</Text>
              {!c.isDeleted ? (
                <View style={styles.actions}>
                  <TouchableOpacity onPress={() => setReplyTo(c)}>
                    <Text style={styles.actionLink}>Reply</Text>
                  </TouchableOpacity>
                  {c.isOwnComment ? (
                    <>
                      <TouchableOpacity
                        onPress={() => {
                          setEditingId(c.id);
                          setText(c.body);
                        }}
                      >
                        <Text style={styles.actionLink}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => deleteMutation.mutate(c.id)}>
                        <Text style={[styles.actionLink, { color: COLORS.dangerText }]}>Delete</Text>
                      </TouchableOpacity>
                    </>
                  ) : null}
                </View>
              ) : null}
            </View>
          ))
        )}
      </ScrollView>

      {replyTo || editingId ? (
        <View style={styles.modeBanner}>
          <Text style={styles.modeText}>
            {editingId ? 'Editing your comment' : `Replying to ${replyTo.authorDisplayName}`}
          </Text>
          <TouchableOpacity
            onPress={() => {
              setReplyTo(null);
              setEditingId(null);
              setText('');
            }}
          >
            <Ionicons name="close" size={16} color={COLORS.brandGreen} />
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.composer}>
        <TextInput
          style={styles.input}
          placeholder="Add a constructive comment..."
          value={text}
          onChangeText={setText}
        />
        <TouchableOpacity
          style={styles.sendBtn}
          disabled={!text.trim() || addMutation.isPending}
          onPress={() => addMutation.mutate()}
        >
          <Ionicons name="send" size={18} color="#000" />
        </TouchableOpacity>
      </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmCanvas },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  sub: { fontSize: 12, color: COLORS.textSecondary },
  list: { padding: 16, paddingBottom: 24 },
  empty: { textAlign: 'center', color: COLORS.textSecondary, marginTop: 32 },
  commentCard: {
    backgroundColor: '#FFF',
    borderRadius: RADIUS.lg,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  replyCard: { marginLeft: 22, backgroundColor: COLORS.mintSurface },
  cHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  author: { fontSize: 12, fontWeight: '800', color: COLORS.brandGreenDark },
  time: { fontSize: 11, color: COLORS.textMuted },
  body: { fontSize: 14, color: COLORS.textPrimary, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 14, marginTop: 8 },
  actionLink: { fontSize: 12, fontWeight: '700', color: COLORS.brandGreen },
  modeBanner: {
    backgroundColor: COLORS.mintSurface,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  modeText: { fontSize: 12, fontWeight: '700', color: COLORS.brandGreenDark },
  composer: {
    flexDirection: 'row',
    padding: 12,
    backgroundColor: '#FFF',
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
    gap: 10
  },
  input: {
    flex: 1,
    backgroundColor: COLORS.lightBackground,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 16,
    height: 44
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primaryOrange,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
