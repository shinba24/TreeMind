import React, { useRef, useEffect, useState } from 'react';
import {
  View, TextInput, TouchableOpacity, Pressable,
  Text, StyleSheet,
} from 'react-native';
import { NodeType, TreeNode } from '../types';
import PromptModal from './PromptModal';

// ── カラー補間 ────────────────────────────────────────────
function lerpHex(a: string, b: string, t: number): string {
  const p = (hex: string, off: number) => parseInt(hex.slice(off, off + 2), 16);
  const r = Math.round(p(a, 1) + (p(b, 1) - p(a, 1)) * t);
  const g = Math.round(p(a, 3) + (p(b, 3) - p(a, 3)) * t);
  const bl = Math.round(p(a, 5) + (p(b, 5) - p(a, 5)) * t);
  return `rgb(${r},${g},${bl})`;
}

function getCardColors(nt: NodeType, w: number) {
  const t = Math.min(1, Math.max(0, (w ?? 0) / 100));
  switch (nt) {
    case 'variable': return {
      bg:      lerpHex('#FFFDF5', '#FDE68A', t),
      border:  lerpHex('#FDE68A', '#D97706', t),
      badge:   lerpHex('#FFFBF0', '#FEF3C7', t),
      badgeTx: lerpHex('#F9A825', '#92400E', t),
    };
    case 'constant': return {   // 青（旧 unset の水色）
      bg:      lerpHex('#F8FBFF', '#BFDBFE', t),
      border:  lerpHex('#BFDBFE', '#2563EB', t),
      badge:   lerpHex('#F0F8FF', '#DBEAFE', t),
      badgeTx: '#1D4ED8',
    };
    default: return {           // unset = グレー（旧 constant の灰色）
      bg:      lerpHex('#FAFAFA', '#E5E7EB', t),
      border:  lerpHex('#E5E7EB', '#6B7280', t),
      badge:   lerpHex('#F5F5F5', '#D1D5DB', t),
      badgeTx: '#52525B',
    };
  }
}

const TYPE_LABEL: Record<NodeType, string> = {
  variable: '変数', constant: '定数', unset: '未分類',
};

function weightColor(w: number): string {
  if (w >= 50) return '#F59E0B';
  if (w >= 25) return '#D97706';
  return '#94A3B8';
}

// ── Props ────────────────────────────────────────────────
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

// ── Component ────────────────────────────────────────────
const NodeItem: React.FC<Props> = ({
  node, depth, isRoot, isCenterPin, autoFocus,
  onTextChange, onAddChild, onDelete, onCycleType, onWeightChange, onCommentChange,
}) => {
  const inputRef = useRef<TextInput>(null);
  const [weightPromptVisible, setWeightPromptVisible] = useState(false);

  useEffect(() => {
    if (autoFocus) {
      const t = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(t);
    }
  }, [autoFocus]);

  const w = node.weight ?? 0;
  const colors = getCardColors(node.nodeType, w);

  const openWeightPicker = () => setWeightPromptVisible(true);

  return (
    <View style={[styles.container, { paddingLeft: depth * 18 }]}>
      {depth > 0 && <View style={[styles.connector, { left: depth * 18 - 10 }]} />}

      <View style={[
        styles.card,
        { backgroundColor: colors.bg, borderColor: isRoot ? '#185FA5' : colors.border },
        isRoot && styles.cardRoot,
        isCenterPin && styles.cardCenterPin,
      ]}>
        {/* センターピンバナー */}
        {isCenterPin && (
          <View style={styles.pinBanner}>
            <Text style={styles.pinBannerText}>★ センターピン</Text>
          </View>
        )}

        {/* ── メイン行 ── */}
        <View style={styles.mainRow}>
          {/* 種別バッジ（タップで切り替え）*/}
          <Pressable
            onPress={onCycleType}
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
            style={[styles.textInput, isRoot && styles.textInputRoot]}
            value={node.text}
            onChangeText={onTextChange}
            placeholder="ノードを入力..."
            placeholderTextColor="#94A3B8"
            multiline
            scrollEnabled={false}
          />

          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.addBtn}
              onPress={onAddChild}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Text style={styles.addBtnText}>＋</Text>
            </TouchableOpacity>
            {!isRoot && (
              <TouchableOpacity
                style={styles.delBtn}
                onPress={onDelete}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Text style={styles.delBtnText}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* ── 重要度行 ── */}
        <View style={styles.weightRow}>
          <Text style={styles.weightLabel}>重要度</Text>
          <Pressable
            style={[styles.weightBtn, w <= 0 && styles.weightBtnOff]}
            onPress={() => onWeightChange(Math.max(0, w - 5))}
            hitSlop={{ top: 5, bottom: 5, left: 6, right: 6 }}
          >
            <Text style={styles.weightBtnText}>−</Text>
          </Pressable>

          <Pressable onPress={openWeightPicker} hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}>
            <Text style={[styles.weightVal, { color: weightColor(w) }]}>
              {Math.round(w)}%
            </Text>
          </Pressable>

          <Pressable
            style={[styles.weightBtn, w >= 100 && styles.weightBtnOff]}
            onPress={() => onWeightChange(Math.min(100, w + 5))}
            hitSlop={{ top: 5, bottom: 5, left: 6, right: 6 }}
          >
            <Text style={styles.weightBtnText}>＋</Text>
          </Pressable>

          <Text style={styles.weightHint}>（兄弟間で自動分配）</Text>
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
        <View style={styles.commentRow}>
          <Text style={styles.commentLabel}>メモ</Text>
          <TextInput
            style={styles.commentInput}
            value={node.comment ?? ''}
            onChangeText={onCommentChange}
            placeholder="コメントを追加..."
            placeholderTextColor="#B0BAC4"
            multiline
            scrollEnabled={false}
          />
        </View>
      </View>
    </View>
  );
};

// ── スタイル ─────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { marginBottom: 7, position: 'relative' },
  connector: {
    position: 'absolute', top: 0, bottom: 0, width: 1,
    backgroundColor: '#CBD5E1', zIndex: 0,
  },
  card: {
    borderWidth: 1.2, borderRadius: 9, overflow: 'hidden',
  },
  cardRoot: { borderWidth: 1.8 },
  cardCenterPin: {
    borderColor: '#F59E0B',
    borderWidth: 2,
    shadowColor: '#F59E0B',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  pinBanner: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  pinBannerText: { fontSize: 10, fontWeight: '700', color: '#D97706' },
  // メイン行
  mainRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 8, paddingVertical: 7, gap: 6,
  },
  badge: {
    paddingHorizontal: 7, paddingVertical: 3,
    borderRadius: 5, alignItems: 'center', minWidth: 44,
  },
  badgePressed: { opacity: 0.6, transform: [{ scale: 0.92 }] },
  badgeText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  textInput: {
    flex: 1, fontSize: 14, color: '#1C2B3A',
    paddingVertical: 1, lineHeight: 20,
  },
  textInputRoot: { fontSize: 15, fontWeight: '600', color: '#0F3F6E' },
  actions: { flexDirection: 'row', gap: 4 },
  addBtn: {
    width: 25, height: 25, borderRadius: 13,
    backgroundColor: '#185FA5', alignItems: 'center', justifyContent: 'center',
  },
  addBtnText: { color: '#fff', fontSize: 15, fontWeight: '700', lineHeight: 17, marginTop: -1 },
  delBtn: {
    width: 25, height: 25, borderRadius: 13,
    backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center',
  },
  delBtnText: { color: '#DC2626', fontSize: 10, fontWeight: '700' },
  // 重要度行
  weightRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 5, gap: 6,
    borderTopWidth: 0.7, borderTopColor: 'rgba(0,0,0,0.07)',
    backgroundColor: 'rgba(0,0,0,0.025)',
  },
  weightLabel: {
    fontSize: 10, fontWeight: '600', color: '#8A9BB0', letterSpacing: 0.4,
  },
  weightBtn: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: '#E2E8F0', alignItems: 'center', justifyContent: 'center',
  },
  weightBtnOff: { backgroundColor: '#F1F5F9', opacity: 0.4 },
  weightBtnText: { fontSize: 14, fontWeight: '700', color: '#475569', lineHeight: 16 },
  weightVal: { fontSize: 14, fontWeight: '800', minWidth: 36, textAlign: 'center' },
  weightHint: { fontSize: 9, color: '#B0BAC4', fontStyle: 'italic' },
  // コメント行
  commentRow: {
    flexDirection: 'row', alignItems: 'flex-start',
    paddingHorizontal: 10, paddingVertical: 5, gap: 6,
    borderTopWidth: 0.7, borderTopColor: 'rgba(0,0,0,0.07)',
  },
  commentLabel: {
    fontSize: 10, fontWeight: '600', color: '#8A9BB0', letterSpacing: 0.4,
    paddingTop: 2, minWidth: 24,
  },
  commentInput: {
    flex: 1, fontSize: 12, color: '#4B5563',
    paddingVertical: 1, lineHeight: 17,
  },
});

export default NodeItem;
