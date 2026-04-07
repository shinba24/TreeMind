import React, { useRef, useEffect, useState } from 'react';
import {
  View, TextInput, TouchableOpacity, Pressable,
  Text, StyleSheet, Animated, Platform,
} from 'react-native';
import { NodeType, TreeNode } from '../types';
import { useTheme } from '../context/ThemeContext';
import { getNodeTypeColors, TYPE_LABEL } from '../theme';
import PromptModal from './PromptModal';

// Web ホバー用ヘルパー
function webHover(onEnter: () => void, onLeave: () => void) {
  if (Platform.OS !== 'web') return {};
  return { onMouseEnter: onEnter, onMouseLeave: onLeave } as any;
}

function weightColor(w: number, isDark: boolean): string {
  if (w >= 60) return isDark ? '#FBBF24' : '#D97706';
  if (w >= 30) return isDark ? '#FCD34D' : '#F59E0B';
  return isDark ? '#64748B' : '#94A3B8';
}

interface Props {
  node: TreeNode;
  depth: number;
  isRoot: boolean;
  isCenterPin: boolean;
  autoFocus?: boolean;
  onTextChange: (text: string) => void;
  onAddChild: () => void;
  onDelete: () => void;
  onCycleType: () => void;
  onWeightChange: (weight: number) => void;
  onCommentChange: (comment: string) => void;
}

const NodeItem: React.FC<Props> = ({
  node, depth, isRoot, isCenterPin, autoFocus,
  onTextChange, onAddChild, onDelete, onCycleType, onWeightChange, onCommentChange,
}) => {
  const { theme, isDark } = useTheme();
  const inputRef = useRef<TextInput>(null);
  const [weightPromptVisible, setWeightPromptVisible] = useState(false);
  const [addHovered, setAddHovered] = useState(false);
  const [delHovered, setDelHovered] = useState(false);
  const pressAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (autoFocus) {
      const t = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(t);
    }
  }, [autoFocus]);

  const w = node.weight ?? 0;
  const colors = getNodeTypeColors(node.nodeType, w, isDark);
  const wColor = weightColor(w, isDark);

  const handlePressIn = () => {
    Animated.spring(pressAnim, { toValue: 0.985, useNativeDriver: true, speed: 30 }).start();
  };
  const handlePressOut = () => {
    Animated.spring(pressAnim, { toValue: 1, useNativeDriver: true, speed: 30 }).start();
  };

  return (
    <View style={[styles.container, { paddingLeft: depth * 20 }]}>
      {depth > 0 && (
        <View style={[
          styles.connector,
          { left: depth * 20 - 11, backgroundColor: theme.borderStrong },
        ]} />
      )}

      <Animated.View style={[
        styles.card,
        {
          backgroundColor: colors.bg,
          borderColor: isCenterPin ? theme.warning : isRoot ? theme.primary : colors.border,
          borderWidth: isCenterPin ? 2 : isRoot ? 1.8 : 1.2,
          shadowColor: isCenterPin ? theme.warning : theme.shadow,
          shadowOpacity: isCenterPin ? 0.25 : 0.06,
          shadowRadius: isCenterPin ? 10 : 4,
          shadowOffset: { width: 0, height: isCenterPin ? 0 : 2 },
          elevation: isCenterPin ? 6 : 2,
          transform: [{ scale: pressAnim }],
        },
      ]}>
        {/* センターピンバナー */}
        {isCenterPin && (
          <View style={[styles.pinBanner, { backgroundColor: theme.warningBg }]}>
            <Text style={[styles.pinBannerText, { color: theme.warning }]}>◆ センターピン</Text>
          </View>
        )}

        {/* ── メイン行 ── */}
        <View style={styles.mainRow}>
          {/* 種別バッジ */}
          <Pressable
            onPress={onCycleType}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            style={({ pressed }) => [
              styles.badge,
              { backgroundColor: colors.badge },
              pressed && styles.badgePressed,
            ]}
          >
            <Text style={[styles.badgeText, { color: colors.badgeTx }]}>
              {TYPE_LABEL[node.nodeType]}
            </Text>
          </Pressable>

          <TextInput
            ref={inputRef}
            style={[
              styles.textInput,
              {
                color: theme.text,
                ...(isRoot && { fontWeight: '700', color: theme.primary, fontSize: 15 }),
              },
            ]}
            value={node.text}
            onChangeText={onTextChange}
            placeholder="ノードを入力..."
            placeholderTextColor={theme.textMuted}
            multiline
            scrollEnabled={false}
          />

          <View style={styles.actions}>
            <TouchableOpacity
              style={[
                styles.actionBtn,
                {
                  backgroundColor: addHovered ? theme.primary : theme.primarySurface,
                  borderColor: theme.primary,
                },
              ]}
              onPress={onAddChild}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              {...webHover(() => setAddHovered(true), () => setAddHovered(false))}
            >
              <Text style={[styles.actionBtnText, { color: addHovered ? theme.primaryText : theme.primary }]}>＋</Text>
            </TouchableOpacity>

            {!isRoot && (
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: delHovered ? theme.dangerBg : 'transparent',
                    borderColor: delHovered ? theme.danger : theme.borderStrong,
                  },
                ]}
                onPress={onDelete}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                {...webHover(() => setDelHovered(true), () => setDelHovered(false))}
              >
                <Text style={[styles.actionBtnText, { color: delHovered ? theme.danger : theme.textMuted, fontSize: 10 }]}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* ── 重要度行 ── */}
        <View style={[styles.weightRow, { borderTopColor: theme.border, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)' }]}>
          <Text style={[styles.weightLabel, { color: theme.textMuted }]}>重要度</Text>

          <Pressable
            style={[styles.weightBtn, { backgroundColor: theme.border }, w <= 0 && styles.weightBtnOff]}
            onPress={() => onWeightChange(Math.max(0, w - 5))}
            hitSlop={{ top: 5, bottom: 5, left: 6, right: 6 }}
          >
            <Text style={[styles.weightBtnText, { color: theme.textSecondary }]}>−</Text>
          </Pressable>

          {/* プログレスバー + 数値 */}
          <View style={styles.weightTrack}>
            <Pressable
              onPress={() => setWeightPromptVisible(true)}
              hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
              style={styles.weightBarWrapper}
            >
              <View style={[styles.weightBarBg, { backgroundColor: theme.border }]}>
                <View style={[
                  styles.weightBarFill,
                  { width: `${w}%` as any, backgroundColor: wColor },
                ]} />
              </View>
            </Pressable>
            <Text style={[styles.weightVal, { color: wColor }]}>{Math.round(w)}%</Text>
          </View>

          <Pressable
            style={[styles.weightBtn, { backgroundColor: theme.border }, w >= 100 && styles.weightBtnOff]}
            onPress={() => onWeightChange(Math.min(100, w + 5))}
            hitSlop={{ top: 5, bottom: 5, left: 6, right: 6 }}
          >
            <Text style={[styles.weightBtnText, { color: theme.textSecondary }]}>＋</Text>
          </Pressable>

          <Text style={[styles.weightHint, { color: theme.textMuted }]}>自動分配</Text>
        </View>

        {/* 重要度入力モーダル */}
        <PromptModal
          visible={weightPromptVisible}
          title="重要度を入力"
          message="0〜100 の整数（兄弟ノードに自動分配されます）"
          defaultValue={String(Math.round(w))}
          placeholder="例: 50"
          onConfirm={(val) => {
            setWeightPromptVisible(false);
            const n = parseInt(val, 10);
            if (!isNaN(n)) onWeightChange(Math.min(100, Math.max(0, n)));
          }}
          onCancel={() => setWeightPromptVisible(false)}
        />

        {/* ── コメント行 ── */}
        <View style={[styles.commentRow, { borderTopColor: theme.border }]}>
          <Text style={[styles.commentLabel, { color: theme.textMuted }]}>メモ</Text>
          <TextInput
            style={[styles.commentInput, { color: theme.textSecondary }]}
            value={node.comment ?? ''}
            onChangeText={onCommentChange}
            placeholder="補足メモを追加..."
            placeholderTextColor={theme.textMuted}
            multiline
            scrollEnabled={false}
          />
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { marginBottom: 8, position: 'relative' },
  connector: {
    position: 'absolute', top: 0, bottom: 0, width: 1.5,
    zIndex: 0, opacity: 0.4,
  },
  card: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  pinBanner: {
    paddingHorizontal: 12, paddingVertical: 4,
  },
  pinBannerText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  mainRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 8, gap: 8,
  },
  badge: {
    paddingHorizontal: 8, paddingVertical: 3.5,
    borderRadius: 6, alignItems: 'center', minWidth: 46,
  },
  badgePressed: { opacity: 0.65, transform: [{ scale: 0.93 }] },
  badgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  textInput: {
    flex: 1, fontSize: 14,
    paddingVertical: 1, lineHeight: 20,
  },
  actions: { flexDirection: 'row', gap: 5 },
  actionBtn: {
    width: 26, height: 26, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.2,
  },
  actionBtnText: { fontSize: 15, fontWeight: '700', lineHeight: 17 },
  // 重要度行
  weightRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 6, gap: 7,
    borderTopWidth: 1,
  },
  weightLabel: {
    fontSize: 10, fontWeight: '600', letterSpacing: 0.4, minWidth: 32,
  },
  weightBtn: {
    width: 22, height: 22, borderRadius: 6,
    alignItems: 'center', justifyContent: 'center',
  },
  weightBtnOff: { opacity: 0.35 },
  weightBtnText: { fontSize: 13, fontWeight: '700', lineHeight: 15 },
  weightTrack: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  weightBarWrapper: { flex: 1 },
  weightBarBg: {
    height: 5, borderRadius: 3, overflow: 'hidden',
  },
  weightBarFill: {
    height: '100%', borderRadius: 3,
  },
  weightVal: { fontSize: 12, fontWeight: '800', minWidth: 34, textAlign: 'right' },
  weightHint: { fontSize: 9, fontStyle: 'italic' },
  // コメント行
  commentRow: {
    flexDirection: 'row', alignItems: 'flex-start',
    paddingHorizontal: 10, paddingVertical: 6, gap: 7,
    borderTopWidth: 1,
  },
  commentLabel: {
    fontSize: 10, fontWeight: '600', letterSpacing: 0.4,
    paddingTop: 2, minWidth: 26,
  },
  commentInput: {
    flex: 1, fontSize: 12,
    paddingVertical: 0, lineHeight: 17,
  },
});

export default NodeItem;
