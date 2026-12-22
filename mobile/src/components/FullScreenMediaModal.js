import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADIUS } from '../theme/tokens';

const SCREEN_WIDTH = Dimensions.get('window').width;

export function FullScreenMediaModal({ visible, mediaUrls = [], initialIndex = 0, title, issueCode, onClose }) {
  const scrollRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [slideWidth, setSlideWidth] = useState(SCREEN_WIDTH);

  useEffect(() => {
    if (visible) {
      setActiveIndex(initialIndex);
      setTimeout(() => {
        scrollRef.current?.scrollTo({ x: initialIndex * slideWidth, animated: false });
      }, 30);
    }
  }, [visible, initialIndex, slideWidth]);

  if (!visible || !mediaUrls.length) return null;

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <View style={{ flex: 1 }}>
            {issueCode ? <Text style={styles.code}>#{issueCode}</Text> : null}
            {title ? (
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
            ) : null}
          </View>
          <View style={styles.counterBadge}>
            <Text style={styles.counterText}>
              {activeIndex + 1} / {mediaUrls.length}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            accessibilityLabel="Close full screen image"
          >
            <Ionicons name="close" size={22} color="#FFF" />
          </TouchableOpacity>
        </View>

        <View
          style={styles.stage}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && w !== slideWidth) setSlideWidth(w);
          }}
        >
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(slideWidth, 1));
              setActiveIndex(Math.max(0, Math.min(mediaUrls.length - 1, idx)));
            }}
          >
            {mediaUrls.map((uri, idx) => (
              <View key={`${uri}-${idx}`} style={[styles.slide, { width: slideWidth }]}>
                <Image source={{ uri }} style={styles.fullImage} resizeMode="contain" />
              </View>
            ))}
          </ScrollView>
        </View>

        {mediaUrls.length > 1 ? (
          <View style={styles.dotsRow}>
            {mediaUrls.map((_, idx) => (
              <View key={idx} style={[styles.dot, idx === activeIndex && styles.dotActive]} />
            ))}
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10
  },
  code: { color: COLORS.accentYellow, fontSize: 11, fontWeight: '800' },
  title: { color: '#FFF', fontSize: 15, fontWeight: '700', marginTop: 1 },
  counterBadge: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill
  },
  counterText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stage: { flex: 1, justifyContent: 'center' },
  slide: { height: '100%', alignItems: 'center', justifyContent: 'center', padding: 8 },
  fullImage: { width: '100%', height: '100%' },
  dotsRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingBottom: 18 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.3)' },
  dotActive: { width: 18, backgroundColor: COLORS.primaryOrange }
});
