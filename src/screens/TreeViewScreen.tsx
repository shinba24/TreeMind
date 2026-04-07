import React, {
  useState, useEffect, useRef, useMemo, useCallback,
} from 'react';
import {
  View, Text, TouchableOpacity, Pressable,
  StyleSheet, SafeAreaView, StatusBar,
  Alert, PanResponder, Platform, Dimensions, Modal, ScrollView,
} from 'react-native';
import Svg, { Path, G, Defs, Filter, FeDropShadow } from 'react-native-svg';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { RootStackParamList, Tree, TreeNode, NodeType } from '../types';
import {
  getTree, saveTree, generateId,
  deleteNodeRecursive, equalizeSiblings, initWeights, findCenterPin,
} from '../storage/treeStorage';
import PromptModal from '../components/PromptModal';
import { useTheme } from '../context/ThemeContext';
import { getNodeTypeColors, TYPE_LABEL } from '../theme';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'TreeView'>;
  route: RouteProp<RootStackParamList, 'TreeView'>;
};

// ── レイアウト定数 ──────────────────────────────────────
const NODE_W    = 160;
const NODE_H    = 72;
const H_GAP     = 90;
const V_GAP     = 20;
const PAD       = 50;
const SCALE_MIN = 0.1;
const SCALE_MAX = 4.0;

interface Pos { x: number; y: number; }
interface Tf  { scale: number; x: number; y: number; }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ── DFSレイアウト ───────────────────────────────────────
function buildLayout(nodes: Record<string, TreeNode>, rootId: string): Map<string, Pos> {
  const pos = new Map<string, Pos>();
  let leaf = 0;
  function place(id: string, depth: number) {
    const n = nodes[id]; if (!n) return;
    const x = PAD + depth * (NODE_W + H_GAP);
    const kids = [...n.childIds].sort((a, b) => (nodes[b]?.weight ?? 0) - (nodes[a]?.weight ?? 0));
    if (!kids.length) { pos.set(id, { x, y: PAD + leaf * (NODE_H + V_GAP) }); leaf++; return; }
    kids.forEach(c => place(c, depth + 1));
    const f = pos.get(kids[0]); const l = pos.get(kids[kids.length - 1]);
    if (f && l) pos.set(id, { x, y: (f.y + l.y) / 2 });
  }
  place(rootId, 0);
  return pos;
}

function treeSize(pos: Map<string, Pos>) {
  let w = 400, h = 300;
  pos.forEach(({ x, y }) => { w = Math.max(w, x + NODE_W + PAD); h = Math.max(h, y + NODE_H + PAD); });
  return { w, h };
}

function getPathNodeIds(nodes: Record<string, TreeNode>, cpId: string | null): Set<string> {
  if (!cpId) return new Set();
  const path = new Set<string>();
  let cur: string | null = cpId;
  while (cur) { path.add(cur); cur = nodes[cur]?.parentId ?? null; }
  return path;
}

function nodeVisualScale(w: number): number {
  return 0.80 + clamp((w ?? 0) / 100, 0, 1) * 0.40;
}

// ── アクションシート型 ──────────────────────────────────
interface SheetAction {
  label: string;
  icon?: string;
  isDestructive?: boolean;
  onPress: () => void;
}

// ══════════════════════════════════════════════════════
const TreeViewScreen: React.FC<Props> = ({ navigation, route }) => {
  const { treeId } = route.params;
  const { theme, isDark, toggle } = useTheme();

  const [tree, setTree] = useState<Tree | null>(null);
  const [tf, setTf]     = useState<Tf>({ scale: 0.7, x: 20, y: 20 });
  const tfRef = useRef(tf);
  useEffect(() => { tfRef.current = tf; }, [tf]);

  const containerRef = useRef<View>(null);
  const hasInited    = useRef(false);

  // モーダル状態
  const [sheetTitle, setSheetTitle]   = useState('');
  const [sheetActions, setSheetActions] = useState<SheetAction[] | null>(null);
  interface PromptCfg { title: string; message?: string; defaultValue?: string; onConfirm: (v: string) => void; }
  const [promptCfg, setPromptCfg] = useState<PromptCfg | null>(null);

  const openPrompt  = useCallback((cfg: PromptCfg) => setPromptCfg(cfg), []);
  const closeSheet  = useCallback(() => setSheetActions(null), []);

  useFocusEffect(
    useCallback(() => {
      getTree(treeId).then(loaded => {
        if (!loaded) return;
        setTree(initWeights(loaded));
        hasInited.current = false;
      });
    }, [treeId])
  );

  const derived = useMemo(() => {
    if (!tree) return null;
    const positions = buildLayout(tree.nodes, tree.rootId);
    const { w, h } = treeSize(positions);
    const conns: { from: string; to: string }[] = [];
    Object.values(tree.nodes).forEach(n => n.childIds.forEach(c => conns.push({ from: n.id, to: c })));
    const cpId    = findCenterPin(tree.nodes, tree.rootId);
    const pathIds = getPathNodeIds(tree.nodes, cpId);
    return { positions, w, h, conns, cpId, pathIds };
  }, [tree]);

  useEffect(() => {
    if (!derived || hasInited.current) return;
    hasInited.current = true;
    const { width: sw, height: sh } = Dimensions.get('window');
    const s = clamp(Math.min((sw - 40) / derived.w, (sh - 180) / derived.h), SCALE_MIN, 1.0);
    setTf({ scale: s, x: Math.max(16, (sw - derived.w * s) / 2), y: 24 });
  }, [derived]);

  // ── Web: ホイールズーム + ドラッグ ──────────────────
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined') return;
    let dragging = false, lx = 0, ly = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const f = e.deltaY < 0 ? 1.09 : 1 / 1.09;
      const el = containerRef.current as unknown as HTMLElement | null;
      const rect = el?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      const cx = e.clientX - rect.left; const cy = e.clientY - rect.top;
      setTf(p => { const ns = clamp(p.scale * f, SCALE_MIN, SCALE_MAX); const r = ns / p.scale; return { scale: ns, x: cx - r*(cx-p.x), y: cy - r*(cy-p.y) }; });
    };
    const onDown = (e: MouseEvent) => {
      const el = containerRef.current as unknown as HTMLElement | null;
      if (!el || e.button !== 0) return;
      const rect = el.getBoundingClientRect?.();
      if (rect && (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)) return;
      dragging = true; lx = e.clientX; ly = e.clientY;
    };
    const onMove = (e: MouseEvent) => { if (!dragging) return; setTf(p => ({ ...p, x: p.x + e.clientX - lx, y: p.y + e.clientY - ly })); lx = e.clientX; ly = e.clientY; };
    const onUp   = () => { dragging = false; };
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  // ── iOS: PanResponder ──────────────────────────────
  const initTf   = useRef<Tf>({ scale: 0.7, x: 20, y: 20 });
  const initDist = useRef<number | null>(null);
  const initMid  = useRef<Pos | null>(null);
  const touchDist = (ts: any[]) => { const [a, b] = ts; return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY); };

  const panResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: (e) => e.nativeEvent.touches.length >= 2,
    onMoveShouldSetPanResponder:  (_, gs) => Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4,
    onPanResponderGrant: (e) => {
      initTf.current = { ...tfRef.current };
      const ts = [...e.nativeEvent.touches];
      if (ts.length >= 2) { initDist.current = touchDist(ts); initMid.current = { x: (ts[0].pageX + ts[1].pageX) / 2, y: (ts[0].pageY + ts[1].pageY) / 2 }; }
      else { initDist.current = null; initMid.current = null; }
    },
    onPanResponderMove: (e, gs) => {
      const ts = [...e.nativeEvent.touches];
      if (ts.length >= 2 && initDist.current && initMid.current) {
        const d = touchDist(ts); const ns = clamp(initTf.current.scale * d / initDist.current, SCALE_MIN, SCALE_MAX);
        const r = ns / initTf.current.scale; const m = initMid.current;
        setTf({ scale: ns, x: m.x - r*(m.x - initTf.current.x), y: m.y - r*(m.y - initTf.current.y) });
      } else { setTf({ scale: initTf.current.scale, x: initTf.current.x + gs.dx, y: initTf.current.y + gs.dy }); }
    },
    onPanResponderRelease: (_, gs) => {
      if (!initDist.current) setTf({ scale: initTf.current.scale, x: initTf.current.x + gs.dx, y: initTf.current.y + gs.dy });
      initDist.current = null; initMid.current = null;
    },
  })).current;

  // ── ノード操作 ─────────────────────────────────────
  const addChildToNode = useCallback((parentId: string, name: string) => {
    setTree(prev => {
      if (!prev) return prev;
      const parent = prev.nodes[parentId];
      const newId  = generateId();
      const newNode: TreeNode = { id: newId, text: name, nodeType: 'unset', parentId, childIds: [], weight: 0 };
      const newSiblings = [...parent.childIds, newId];
      const updated = equalizeSiblings({ ...prev.nodes, [parentId]: { ...parent, childIds: newSiblings }, [newId]: newNode }, newSiblings);
      const t = { ...prev, nodes: updated, updatedAt: Date.now() };
      saveTree(t); return t;
    });
  }, []);

  const deleteNodeFromView = useCallback((nodeId: string) => {
    setTree(prev => {
      if (!prev) return prev;
      const node = prev.nodes[nodeId];
      if (!node || !node.parentId) return prev;
      const parent = prev.nodes[node.parentId];
      const remaining = parent.childIds.filter(id => id !== nodeId);
      let updated = deleteNodeRecursive(prev.nodes, nodeId);
      updated[node.parentId] = { ...updated[node.parentId], childIds: remaining };
      if (remaining.length > 0) updated = equalizeSiblings(updated, remaining);
      const t = { ...prev, nodes: updated, updatedAt: Date.now() };
      saveTree(t); return t;
    });
  }, []);

  const renameNode = useCallback((nodeId: string, name: string) => {
    setTree(prev => {
      if (!prev) return prev;
      const t = { ...prev, nodes: { ...prev.nodes, [nodeId]: { ...prev.nodes[nodeId], text: name } }, updatedAt: Date.now() };
      saveTree(t); return t;
    });
  }, []);

  const editComment = useCallback((nodeId: string, comment: string) => {
    setTree(prev => {
      if (!prev) return prev;
      const t = { ...prev, nodes: { ...prev.nodes, [nodeId]: { ...prev.nodes[nodeId], comment } }, updatedAt: Date.now() };
      saveTree(t); return t;
    });
  }, []);

  const editEdgeComment = useCallback((nodeId: string, edgeComment: string) => {
    setTree(prev => {
      if (!prev) return prev;
      const t = { ...prev, nodes: { ...prev.nodes, [nodeId]: { ...prev.nodes[nodeId], edgeComment } }, updatedAt: Date.now() };
      saveTree(t); return t;
    });
  }, []);

  // ── ノードタップ → ActionSheet ─────────────────────
  const handleNodeTap = useCallback((nodeId: string) => {
    if (!tree) return;
    const node   = tree.nodes[nodeId];
    const isRoot = nodeId === tree.rootId;
    setSheetTitle(node.text ? `「${node.text.slice(0, 24)}」` : '（名前なし）');
    setSheetActions([
      { label: '子ノードを追加', icon: '＋', onPress: () => { closeSheet(); openPrompt({ title: '子ノードを追加', message: 'ノード名を入力してください', defaultValue: '', onConfirm: (name) => { if (name.trim()) addChildToNode(nodeId, name.trim()); } }); } },
      { label: 'ノード名を編集', icon: '✏', onPress: () => { closeSheet(); openPrompt({ title: 'ノード名を編集', defaultValue: node.text, onConfirm: (name) => renameNode(nodeId, name) }); } },
      { label: 'コメントを編集', icon: '💬', onPress: () => { closeSheet(); openPrompt({ title: 'コメントを編集', message: 'メモ・補足を入力してください', defaultValue: node.comment ?? '', onConfirm: (text) => editComment(nodeId, text) }); } },
      ...(!isRoot ? [{
        label: 'このノードを削除', icon: '🗑', isDestructive: true,
        onPress: () => {
          closeSheet();
          Alert.alert('ノードを削除', `「${node.text || 'このノード'}」と全ての子ノードを削除しますか？`, [
            { text: 'キャンセル', style: 'cancel' },
            { text: '削除', style: 'destructive', onPress: () => deleteNodeFromView(nodeId) },
          ]);
        },
      }] : []),
    ]);
  }, [tree, addChildToNode, renameNode, deleteNodeFromView, editComment, openPrompt, closeSheet]);

  if (!tree || !derived) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.headerBg }]}>
        <View style={[styles.loading, { backgroundColor: theme.bg }]}>
          <Text style={[styles.loadingText, { color: theme.textMuted }]}>読み込み中...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const { positions, w: tw, h: th, conns, cpId, pathIds } = derived;
  const hasPath    = pathIds.size > 0;
  const allNodes   = Object.values(tree.nodes);
  const varCount   = allNodes.filter(n => n.nodeType === 'variable').length;
  const constCount = allNodes.filter(n => n.nodeType === 'constant').length;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.headerBg }]}>
      <StatusBar barStyle="light-content" />

      {/* ── ヘッダー ── */}
      <View style={[styles.header, { backgroundColor: theme.headerBg }]}>
        <TouchableOpacity
          style={[styles.backBtn, { backgroundColor: 'rgba(255,255,255,0.1)' }]}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.backBtnText}>‹</Text>
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>{tree.title}</Text>
          <Text style={[styles.headerSub, { color: 'rgba(255,255,255,0.5)' }]}>ロジックツリービュー</Text>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity style={[styles.iconBtn, { backgroundColor: 'rgba(255,255,255,0.1)' }]} onPress={toggle}>
            <Text style={styles.iconBtnText}>{isDark ? '☀' : '🌙'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── 統計バー ── */}
      <View style={[styles.statsBar, { backgroundColor: theme.statsBg }]}>
        <View style={styles.statRow}>
          <View style={[styles.statDot, { backgroundColor: theme.warning }]} />
          <Text style={[styles.statText, { color: 'rgba(255,255,255,0.7)' }]}>変数 <Text style={[styles.statNum, { color: '#fff' }]}>{varCount}</Text></Text>
        </View>
        <View style={[styles.statDiv, { backgroundColor: 'rgba(255,255,255,0.15)' }]} />
        <View style={styles.statRow}>
          <View style={[styles.statDot, { backgroundColor: '#60A5FA' }]} />
          <Text style={[styles.statText, { color: 'rgba(255,255,255,0.7)' }]}>定数 <Text style={[styles.statNum, { color: '#fff' }]}>{constCount}</Text></Text>
        </View>
        {cpId && (
          <>
            <View style={[styles.statDiv, { backgroundColor: 'rgba(255,255,255,0.15)' }]} />
            <View style={[styles.pinChip, { backgroundColor: 'rgba(245,158,11,0.18)', borderColor: 'rgba(245,158,11,0.4)' }]}>
              <Text style={[styles.pinChipText, { color: '#FBBF24' }]}>◆ {tree.nodes[cpId]?.text?.slice(0, 14) || 'センターピン'}</Text>
            </View>
          </>
        )}
        <View style={{ flex: 1 }} />
        <Text style={[styles.statHint, { color: 'rgba(255,255,255,0.35)' }]}>
          {Platform.OS === 'web' ? 'ホイール：拡大 / ドラッグ：移動' : 'ピンチ：拡大 / スワイプ：移動'}
        </Text>
      </View>

      {/* ── キャンバス ── */}
      <View
        ref={containerRef}
        style={[styles.canvas, { backgroundColor: theme.canvasBg }]}
        {...(Platform.OS !== 'web' ? panResponder.panHandlers : {})}
      >
        {/* SVG 接続線 */}
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
          <G transform={`translate(${tf.x},${tf.y}) scale(${tf.scale})`}>
            {conns.map(({ from, to }) => {
              const fp = positions.get(from); const tp = positions.get(to);
              if (!fp || !tp) return null;
              const x1 = fp.x + NODE_W; const y1 = fp.y + NODE_H / 2;
              const x2 = tp.x;          const y2 = tp.y + NODE_H / 2;
              const mx = (x1 + x2) / 2;
              const isPin  = to === cpId;
              const onPath = hasPath && pathIds.has(from) && pathIds.has(to);
              const strokeColor = onPath
                ? (isPin ? '#F59E0B' : isDark ? '#60A5FA' : '#3B82F6')
                : (isDark ? '#334155' : '#CBD5E1');
              return (
                <Path
                  key={`${from}-${to}`}
                  d={`M ${x1} ${y1} C ${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`}
                  stroke={strokeColor}
                  strokeWidth={isPin ? 3.5 : onPath ? 2.5 : 1.6}
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray={onPath ? undefined : '0'}
                  opacity={hasPath && !onPath ? 0.7 : 1}
                />
              );
            })}
          </G>
        </Svg>

        {/* ノードボックス */}
        {Array.from(positions.entries()).map(([nodeId, pos]) => {
          const node  = tree.nodes[nodeId]; if (!node) return null;
          const w     = node.weight ?? 0;
          const isPin = nodeId === cpId;
          const isRoot = nodeId === tree.rootId;
          const onPath = !hasPath || pathIds.has(nodeId);
          const vs     = nodeVisualScale(w);
          const colors = getNodeTypeColors(node.nodeType, w, isDark);
          const cx = (pos.x + NODE_W / 2) * tf.scale + tf.x;
          const cy = (pos.y + NODE_H / 2) * tf.scale + tf.y;
          const nw = NODE_W * tf.scale * vs;
          const nh = NODE_H * tf.scale * vs;

          return (
            <Pressable
              key={nodeId}
              onPress={() => handleNodeTap(nodeId)}
              style={[
                styles.nodeBox,
                {
                  left: cx - nw / 2, top: cy - nh / 2,
                  width: nw, height: nh,
                  backgroundColor: colors.bg,
                  borderColor: isPin
                    ? theme.warning
                    : isRoot
                    ? theme.primary
                    : colors.border,
                  borderWidth: (isPin ? 2.5 : isRoot ? 2 : 1.4) * Math.min(tf.scale, 1),
                  borderRadius: 11 * tf.scale,
                  shadowColor: isPin ? theme.warning : (isRoot ? theme.primary : 'transparent'),
                  shadowOpacity: isPin ? 0.5 : isRoot ? 0.2 : 0,
                  shadowRadius: isPin ? 12 * tf.scale : 5 * tf.scale,
                  shadowOffset: { width: 0, height: 0 },
                  elevation: isPin ? 8 : isRoot ? 3 : 1,
                  opacity: onPath ? 1 : 0.72,
                },
              ]}
            >
              {/* ピンバナー */}
              {isPin && (
                <View style={[
                  styles.nodePinBanner,
                  { backgroundColor: theme.warningBg, height: Math.max(12, 14 * tf.scale) },
                ]}>
                  <Text style={[styles.nodePinText, { fontSize: clamp(7 * tf.scale, 5, 10), color: theme.warning }]}>
                    ◆ センターピン
                  </Text>
                </View>
              )}

              <View style={[styles.nodeInner, { padding: 6 * tf.scale }]}>
                <View style={styles.nodeTopRow}>
                  {/* 種別バッジ */}
                  <View style={[
                    styles.nodeBadge,
                    {
                      backgroundColor: colors.badge,
                      paddingHorizontal: 5 * tf.scale,
                      paddingVertical: 1.5 * tf.scale,
                      borderRadius: 4 * tf.scale,
                    },
                  ]}>
                    <Text style={[styles.nodeBadgeText, { color: colors.badgeTx, fontSize: clamp(7 * tf.scale, 5, 10) }]}>
                      {isRoot ? '問い' : TYPE_LABEL[node.nodeType]}
                    </Text>
                  </View>

                  {/* 重要度 */}
                  <View style={[styles.nodeWeightChip, { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)' }]}>
                    <Text style={[styles.nodeWeightText, { fontSize: clamp(9 * tf.scale, 6, 12), color: isPin ? theme.warning : theme.textMuted }]}>
                      {Math.round(w)}%
                    </Text>
                  </View>
                </View>

                {/* ノード名 */}
                <Text
                  style={[
                    styles.nodeText,
                    {
                      fontSize: clamp(11 * tf.scale, 7, 14),
                      color: isPin ? theme.warningText : (isRoot ? theme.primary : theme.text),
                      fontWeight: (isRoot || isPin) ? '700' : '500',
                      marginTop: 3 * tf.scale,
                    },
                  ]}
                  numberOfLines={2}
                  ellipsizeMode="tail"
                >
                  {node.text || '（空）'}
                </Text>

                {/* コメント */}
                {node.comment ? (
                  <Text style={[styles.nodeComment, { fontSize: clamp(8 * tf.scale, 5, 9), color: theme.textMuted }]} numberOfLines={1}>
                    💬 {node.comment}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}

        {/* エッジコメント気泡 */}
        {conns.map(({ from, to }) => {
          const fp = positions.get(from); const tp = positions.get(to);
          if (!fp || !tp) return null;
          const childNode = tree.nodes[to]; if (!childNode) return null;
          const x1 = fp.x + NODE_W; const y1 = fp.y + NODE_H / 2;
          const x2 = tp.x;          const y2 = tp.y + NODE_H / 2;
          const bx = ((x1 + x2) / 2) * tf.scale + tf.x;
          const by = ((y1 + y2) / 2) * tf.scale + tf.y;
          const hasEdgeComment = !!childNode.edgeComment;
          const onPath     = !hasPath || (pathIds.has(from) && pathIds.has(to));
          const bubbleSize = Math.max(16, 22 * tf.scale);
          return (
            <Pressable
              key={`ec-${from}-${to}`}
              onPress={() => openPrompt({
                title: 'エッジコメントを編集',
                message: `${tree.nodes[from]?.text || '親'} → ${childNode.text || '子'}`,
                defaultValue: childNode.edgeComment ?? '',
                onConfirm: (text) => editEdgeComment(to, text),
              })}
              style={[
                styles.edgeBubble,
                {
                  left: bx - bubbleSize / 2, top: by - bubbleSize / 2,
                  width: bubbleSize, height: bubbleSize, borderRadius: bubbleSize / 2,
                  opacity: onPath ? (hasEdgeComment ? 1 : 0.4) : 0.18,
                  backgroundColor: hasEdgeComment ? theme.warningBg : theme.surface,
                  borderColor: hasEdgeComment ? theme.warning : theme.border,
                  borderWidth: hasEdgeComment ? 1.5 : 1,
                },
              ]}
            >
              <Text style={[styles.edgeBubbleIcon, { fontSize: clamp(10 * tf.scale, 7, 13) }]}>
                {hasEdgeComment ? '💬' : '＋'}
              </Text>
            </Pressable>
          );
        })}

        {/* ズームコントロール（右下） */}
        <View style={[styles.zoomCtrl, { backgroundColor: theme.surface, borderColor: theme.border, shadowColor: theme.shadow }]}>
          <TouchableOpacity
            style={[styles.zoomBtn, { borderBottomColor: theme.border }]}
            onPress={() => setTf(p => { const ns = clamp(p.scale * 1.25, SCALE_MIN, SCALE_MAX); const r = ns/p.scale; const { width: sw, height: sh } = Dimensions.get('window'); const cx = sw/2; const cy = sh/2; return { scale: ns, x: cx - r*(cx-p.x), y: cy - r*(cy-p.y) }; })}
          >
            <Text style={[styles.zoomBtnText, { color: theme.text }]}>＋</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.zoomBtn}
            onPress={() => setTf(p => { const ns = clamp(p.scale / 1.25, SCALE_MIN, SCALE_MAX); const r = ns/p.scale; const { width: sw, height: sh } = Dimensions.get('window'); const cx = sw/2; const cy = sh/2; return { scale: ns, x: cx - r*(cx-p.x), y: cy - r*(cy-p.y) }; })}
          >
            <Text style={[styles.zoomBtnText, { color: theme.text }]}>−</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── 凡例バー ── */}
      <View style={[styles.legend, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        {(['variable', 'constant', 'unset'] as NodeType[]).map(nt => {
          const c = getNodeTypeColors(nt, 0, isDark);
          return (
            <View key={nt} style={styles.legItem}>
              <View style={[styles.legDot, { backgroundColor: c.accent }]} />
              <Text style={[styles.legText, { color: theme.textSecondary }]}>{TYPE_LABEL[nt]}</Text>
            </View>
          );
        })}
        <View style={styles.legItem}>
          <Text style={[styles.legPin, { color: theme.warning }]}>◆</Text>
          <Text style={[styles.legText, { color: theme.textSecondary }]}>センターピン</Text>
        </View>
        {cpId && (
          <View style={styles.legItem}>
            <Text style={[styles.legText, { color: theme.warning, fontWeight: '700' }]}>— ハイライトパス</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <Text style={[styles.legHint, { color: theme.textMuted }]}>ノードタップで操作</Text>
      </View>

      {/* ── ActionSheet モーダル ── */}
      <Modal visible={sheetActions !== null} transparent animationType="slide" onRequestClose={closeSheet}>
        <Pressable style={styles.sheetOverlay} onPress={closeSheet}>
          <View style={[styles.sheetContainer, { backgroundColor: theme.surface }]} onStartShouldSetResponder={() => true}>
            <View style={[styles.sheetHandle, { backgroundColor: theme.borderStrong }]} />
            <Text style={[styles.sheetTitle, { color: theme.text }]}>{sheetTitle}</Text>
            <Text style={[styles.sheetSubtitle, { color: theme.textMuted }]}>操作を選択してください</Text>

            {(sheetActions ?? []).map((action, i) => (
              <TouchableOpacity
                key={i}
                style={[
                  styles.sheetAction,
                  { backgroundColor: theme.bg, borderColor: theme.border },
                  action.isDestructive && { backgroundColor: theme.dangerBg, borderColor: theme.danger },
                ]}
                onPress={action.onPress}
                activeOpacity={0.75}
              >
                <View style={styles.sheetActionRow}>
                  {action.icon && (
                    <Text style={[styles.sheetActionIcon, action.isDestructive && { opacity: 1 }]}>{action.icon}</Text>
                  )}
                  <Text style={[
                    styles.sheetActionText,
                    { color: theme.text },
                    action.isDestructive && { color: theme.danger },
                  ]}>
                    {action.label}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={[styles.sheetCancel, { backgroundColor: theme.bg, borderColor: theme.border }]}
              onPress={closeSheet}
              activeOpacity={0.7}
            >
              <Text style={[styles.sheetCancelText, { color: theme.textSecondary }]}>キャンセル</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* PromptModal */}
      <PromptModal
        visible={promptCfg !== null}
        title={promptCfg?.title ?? ''}
        message={promptCfg?.message}
        defaultValue={promptCfg?.defaultValue ?? ''}
        onConfirm={(value) => { const cfg = promptCfg; setPromptCfg(null); cfg?.onConfirm(value); }}
        onCancel={() => setPromptCfg(null)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { fontSize: 15 },
  // Header
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, paddingVertical: 10, gap: 8,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  backBtnText: { color: '#fff', fontSize: 22, fontWeight: '300', marginTop: -1 },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#fff', textAlign: 'center' },
  headerSub: { fontSize: 10, marginTop: 2 },
  headerRight: { width: 60, alignItems: 'flex-end' },
  iconBtn: {
    width: 34, height: 34, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center',
  },
  iconBtnText: { color: 'rgba(255,255,255,0.9)', fontSize: 16 },
  // Stats bar
  statsBar: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap',
    paddingHorizontal: 14, paddingVertical: 8, gap: 10,
  },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statDot: { width: 7, height: 7, borderRadius: 3.5 },
  statText: { fontSize: 12, fontWeight: '500' },
  statNum: { fontWeight: '800', fontSize: 13 },
  statDiv: { width: 1, height: 14 },
  pinChip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  pinChipText: { fontSize: 11, fontWeight: '700' },
  statHint: { fontSize: 10, fontStyle: 'italic' },
  // Canvas
  canvas: { flex: 1, overflow: 'hidden' },
  // Node boxes
  nodeBox: { position: 'absolute', overflow: 'hidden' },
  nodePinBanner: { alignItems: 'center', justifyContent: 'center' },
  nodePinText: { fontWeight: '800' },
  nodeInner: { flex: 1 },
  nodeTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nodeBadge: {},
  nodeBadgeText: { fontWeight: '800', letterSpacing: 0.2 },
  nodeWeightChip: { paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 },
  nodeWeightText: { fontWeight: '700' },
  nodeText: { lineHeight: 1.3 * 14 },
  nodeComment: { marginTop: 2, fontStyle: 'italic' },
  // Edge bubbles
  edgeBubble: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  edgeBubbleIcon: {},
  // Zoom controls
  zoomCtrl: {
    position: 'absolute', right: 16, bottom: 16,
    borderRadius: 12, borderWidth: 1, overflow: 'hidden',
    shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  zoomBtn: {
    width: 40, height: 40, alignItems: 'center', justifyContent: 'center',
    borderBottomWidth: 0,
  },
  zoomBtnText: { fontSize: 22, fontWeight: '300', lineHeight: 26 },
  // Legend bar
  legend: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap',
    paddingHorizontal: 14, paddingVertical: 8, gap: 12, borderTopWidth: 1,
  },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legDot: { width: 8, height: 8, borderRadius: 4 },
  legPin: { fontSize: 10 },
  legText: { fontSize: 11, fontWeight: '500' },
  legHint: { fontSize: 10, fontStyle: 'italic' },
  // ActionSheet
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheetContainer: {
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 36,
  },
  sheetHandle: {
    width: 42, height: 4, borderRadius: 2,
    alignSelf: 'center', marginBottom: 16,
  },
  sheetTitle: { fontSize: 15, fontWeight: '700', textAlign: 'center', marginBottom: 3 },
  sheetSubtitle: { fontSize: 12, textAlign: 'center', marginBottom: 14 },
  sheetAction: {
    paddingVertical: 13, borderRadius: 12, marginBottom: 8,
    paddingHorizontal: 16, borderWidth: 1,
  },
  sheetActionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sheetActionIcon: { fontSize: 16, opacity: 0.7 },
  sheetActionText: { fontSize: 15, fontWeight: '600' },
  sheetCancel: {
    paddingVertical: 13, borderRadius: 12,
    marginTop: 4, paddingHorizontal: 16, borderWidth: 1,
  },
  sheetCancelText: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
});

export default TreeViewScreen;
