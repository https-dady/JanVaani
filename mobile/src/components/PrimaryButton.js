import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { COLORS, RADIUS } from '../theme/tokens';

export function PrimaryButton({ title, onPress, loading = false, disabled = false, variant = 'primary', style, textStyle }) {
  const isOutline = variant === 'outline';
  const isDark = variant === 'dark';

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        styles.btn,
        isOutline && styles.outlineBtn,
        isDark && styles.darkBtn,
        (disabled || loading) && { opacity: 0.6 },
        style
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isOutline ? COLORS.brandGreen : '#000'} />
      ) : (
        <Text
          style={[
            styles.text,
            isOutline && styles.outlineText,
            isDark && styles.darkText,
            textStyle
          ]}
        >
          {title}
        </Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    backgroundColor: COLORS.primaryOrange,
    borderRadius: RADIUS.pill,
    paddingVertical: 15,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50
  },
  outlineBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle
  },
  darkBtn: {
    backgroundColor: COLORS.darkSurface
  },
  text: {
    color: '#000000',
    fontSize: 15,
    fontWeight: '700'
  },
  outlineText: {
    color: COLORS.brandGreen
  },
  darkText: {
    color: '#FFFFFF'
  }
});
