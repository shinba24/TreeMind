import React, {
  useState, useEffect, useRef, useMemo, useCallback,
} from 'react';
import {
  View, Text, TouchableOpacity, Pressable,
  StyleSheet, SafeAreaView, StatusBar,
  Alert, PanResponder, Platform, Dimensions, Modal, ScrollView,
} from 'react-native';
import Svg, { Path, G } from 'react-native-svg';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { RootStackParamList, Tree, TreeNode, NodeType } from '../types';
import {
  getTree, saveTree, generateId,
  deleteNodeRecursive, equalizeSiblings, initWeights, findCenterPin,
} from '../storage/treeStorage';
import PromptModal from '../components/PromptModal';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'TreeView'>;
  route: RouteProp<RootStackParamList, 'TreeView'>;
};

// ── レイアウト定数 ──────────────────────────────────────
const NODE_W  = 150;
const NODE_H  = 70;
const H_GAP   = 80;
const V_GAP   = 18;
const PAD     = 44;
const SCALE_MIN = 0.12;
const SCALE_MAX = 4.0;

interface Pos { x: number; y: number; }
interface Tf  { scale: number; x: number; y: number; }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ── DFSレイアウト ───────────────────────────────────────
function buildLayout(nodes: Record<string, TreeNode>, rootId: string): Map<string, Pos> {
  const pos = new Map<string, Pos>();
  let leaf = 0;
  function place(id: string, depth: number) {
    const n = nodes[id];
    if (!n) return;
    const x = PAD + depth * (NODE_W + H_GAP);
    const kids = [...n.childIds].sort((a, b) => (nodes[b]?.weight ?? 0) - (nodes[a]?.weight ?? 0));
    if (!kids.length) {
      pos.set(id, { x, y: PAD + leaf * (NODE_H + V_GAP) }); leaf++; return;
    }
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

// ── カラー補間 ──────────────────────────────────────────
function lerpHex(a: string, b: string, t: number): string {
  const p = (s: string, o: number) => parseInt(s.slice(o, o + 2), 16);
  return `rgb(${Math.round(p(a,1)+(p(b,1)-p(a,1))*t)},${Math.round(p(a,3)+(p(b,3)-p(a,3))*t)},${Math.round(p(a,5)+(p(b,5)-p(a,5))*t)})`;
}

const THEME: Record<NodeType, { bg0:string; bg1:string; bdr0:string; bdr1:string; badge:string; badgeTx:string }> = {
  variable: { bg0:'#FFFDF5', bg1:'#FDE68A', bdr0:'#FDE68A', bdr1:'#D97706', badge:'#FEF3C7', badgeTx:'#92400E' },
  constant: { bg0:'#F8FBFF', bg1:'#BFDBFE', bdr0:'#BFDBFE', bdr1:'#2563EB', badge:'#DBEAFE', badgeTx:'#1D4ED8' },
  unset:    { bg0:'#FAFAFA', bg1:'#E5E7EB', bdr0:'#E5E7EB', bdr1:'#6B7280', badge:'#E4E4E7', badgeTx:'#52525B' },
};

function nodeColors(nt: NodeType, w: number) {
  const t = clamp((w ?? 0) / 100, 0, 1); const th = THEME[nt];
  return { bg: lerpHex(th.bg0, th.bg1, t), border: lerpHex(th.bdr0, th.bdr1, t), badge: th.badge, badgeTx: th.badgeTx };
}

const TYPE_LABEL: Record<NodeType, string> = { variable:'変数', constant:'定数', unset:'未分類' };

function nodeVisualScale(w: number): number { return 0.78 + clamp((w ?? 0) / 100, 0, 1) * 0.44; }

// ── アクションシート項目 ────────────────────────────────
interface SheetAction {
  label: string;
  isDestructive?: boolean;
  onPress: () => void;
}

// ══════════════════════════════════════════════════════
const TreeViewScreen: React.FC<Props> = ({ navigation, route }) => {
  const { treeId } = route.params;
  const [tree, setTree] = useState<Tree | null>(null);
  const [tf, setTf] = useState<Tf>({ scale: 0.7, x: 20, y: 20 });
  const tfRef = useRef(tf);
  useEffect(() => { tfRef.current = tf; }, [tf]);

  const containerRef = useRef<View>(null);
  const hasInited = useRef(false);

  // ── モーダル状態 ──────────────────────────────────────
  // アクションシート（ノードタップメニュー）
  const [sheetTitle, setSheetTitle] = useState('');
  const [sheetActions, setSheetActions] = useState<SheetAction[] | null>(null);
  // プロンプト（テキスト入力）
  interface PromptCfg { title: string; message?: string; defaultValue?: string; onConfirm: (v: string) => void; }
  const [promptCfg, setPromptCfg] = useState<PromptCfg | null>(null);

  const openPrompt = useCallback((cfg: PromptCfg) => setPromptCfg(cfg), []);
  const closeSheet = useCallback(() => setSheetActions(null), []);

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
    const cpId = findCenterPin(tree.nodes, tree.rootId);
    const pathIds = getPathNodeIds(tree.nodes, cpId);
    return { positions, w, h, conns, cpId, pathIds };
  }, [tree]);

  useEffect(() => {
    if (!derived || hasInited.current) return;
    hasInited.current = true;
    const { width: sw, height: sh } = Dimensions.get('window');
    const s = clamp(Math.min((sw - 40) / derived.w, (sh - 160) / derived.h), SCALE_MIN, 1.0);
    setTf({ scale: s, x: Math.max(16, (sw - derived.w * s) / 2), y: 20 });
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
    const onUp = () => { dragging = false; };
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
  const initTf = useRef<Tf>({ scale: 0.7, x: 20, y: 20 });
  const initDist = useRef<number | null>(null);
  const initMid = useRef<Pos | null>(null);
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
      const newId = generateId();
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
    const node = tree.nodes[nodeId];
    const isRoot = nodeId === tree.rootId;

    setSheetTitle(node.text ? `「${node.text.slice(0, 20)}」` : '（名前なし）');
    setSheetActions([
      {
        label: '子ノードを追加',
        onPress: () => {
          closeSheet();
          openPrompt({
            title: '子ノードを追加', message: 'ノード名を入力してください', defaultValue: '',
            onConfirm: (name) => { if (name.trim()) addChildToNode(nodeId, name.trim()); },
          });
        },
      },
      {
        label: 'ノード名を編集',
        onPress: () => {
          closeSheet();
          openPrompt({
            title: 'ノード名を編集', defaultValue: node.text,
            onConfirm: (name) => renameNode(nodeId, name),
          });
        },
      },
      {
        label: 'コメントを編集',
        onPress: () => {
          closeSheet();
          openPrompt({
            title: 'コメントを編集', message: 'メモ・補足を入力してください', defaultValue: node.comment ?? '',
            onConfirm: (text) => editComment(nodeId, text),
          });
        },
      },
      ...(!isRoot ? [{
        label: 'このノードを削除',
        isDestructive: true,
        onPress: () => {
          closeSheet();
          Alert.alert(
            'ノードを削除',
            `「${node.text || 'このノード'}」と全ての子ノードを削除しますか？`,
            [
              { text: 'キャンセル', style: 'cancel' },
              { text: '削除', style: 'destructive', onPress: () => deleteNodeFromView(nodeId) },
            ]
          );
        },
      }] : []),
    ]);
  }, [tree, addChildToNode, renameNode, deleteNodeFromView, editComment, openPrompt, closeSheet]);

  if (!tree || !derived) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loading}><Text style={styles.loadingText}>読み込み中...</Text></View>
      </SafeAreaView>
    );
  }

  const { positions, w: tw, h: th, conns, cpId, pathIds } = derived;
  const hasPath = pathIds.size > 0;
  const allNodes = Object.values(tree.nodes);
  const varCount   = allNodes.filter(n => n.nodeType === 'variable').length;
  const constCount = allNodes.filter(n => n.nodeType === 'constant').length;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#185FA5" />

      {/* ヘッダー */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} hitSlop={{ top:8, bottom:8, left:8, right:8 }}>
          <Text style={styles.backBtnText}>‹ 戻る</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>{tree.title}</Text>
          <Text style={styles.headerSub}>ロジックツリービュー</Text>
        </View>
        <View style={{ width: 60 }} />
      </View>

      {/* 統計バー */}
      <View style={styles.statsBar}>
        <Text style={styles.statText}><Text style={styles.statNum}>{allNodes.length}</Text> ノード</Text>
        <View style={styles.statDiv} />
        <View style={styles.statRow}><View style={[styles.statDot, { backgroundColor: '#F59E0B' }]} /><Text style={styles.statText}><Text style={styles.statNum}>{varCount}</Text> 変数</Text></View>
        <View style={styles.statDiv} />
        <View style={styles.statRow}><View style={[styles.statDot, { backgroundColor: '#60A5FA' }]} /><Text style={styles.statText}><Text style={styles.statNum}>{constCount}</Text> 定数</Text></View>
        {cpId && (<><View style={styles.statDiv} /><Text style={styles.statPin} numberOfLines={1}>★ {tree.nodes[cpId]?.text?.slice(0, 12) || 'センターピン'}</Text></>)}
        <View style={{ flex: 1 }} />
        <Text style={styles.statHint}>{Platform.OS === 'web' ? 'ホイール拡大・ドラッグ移動' : 'ピンチ拡大・スワイプ移動'}</Text>
      </View>

      {/* キャンバス */}
      <View ref={containerRef} style={styles.canvas} {...(Platform.OS !== 'web' ? panResponder.panHandlers : {})}>
        {/* SVG 接続線 */}
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
          <G transform={`translate(${tf.x},${tf.y}) scale(${tf.scale})`}>
            {conns.map(({ from, to }) => {
              const fp = positions.get(from); const tp = positions.get(to);
              if (!fp || !tp) return null;
              const x1 = fp.x + NODE_W, y1 = fp.y + NODE_H / 2;
              const x2 = tp.x,          y2 = tp.y + NODE_H / 2;
              const mx = (x1 + x2) / 2;
              const isPin  = to === cpId;
              const onPath = hasPath && pathIds.has(from) && pathIds.has(to);
              return (
                <Path
                  key={`${from}-${to}`}
                  d={`M ${x1} ${y1} C ${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`}
                  stroke={onPath ? '#F59E0B' : '#CBD5E1'}
                  strokeWidth={isPin ? 3.5 : onPath ? 2.5 : 1.8}
                  fill="none" strokeLinecap="round"
                  opacity={hasPath && !onPath ? 0.7 : 1}
                />
              );
            })}
          </G>
        </Svg>

        {/* ノードボックス */}
        {Array.from(positions.entries()).map(([nodeId, pos]) => {
          const node = tree.nodes[nodeId]; if (!node) return null;
          const w = node.weight ?? 0;
          const isPin  = nodeId === cpId;
          const isRoot = nodeId === tree.rootId;
          const onPath = !hasPath || pathIds.has(nodeId);
          const vs = nodeVisualScale(w);
          const colors = nodeColors(node.nodeType, w);
          const cx = (pos.x + NODE_W / 2) * tf.scale + tf.x;
          const cy = (pos.y + NODE_H / 2) * tf.scale + tf.y;
          const nw = NODE_W * tf.scale * vs;
          const nh = NODE_H * tf.scale * vs;
          return (
            <Pressable
              key={nodeId}
              onPress={() => handleNodeTap(nodeId)}
              style={[styles.nodeBox, {
                left: cx - nw / 2, top: cy - nh / 2, width: nw, height: nh,
                backgroundColor: colors.bg,
                borderColor: isPin ? '#F59E0B' : (isRoot ? '#185FA5' : colors.border),
                borderWidth: (isPin ? 2.5 : isRoot ? 2 : 1.4) * tf.scale,
                borderRadius: 10 * tf.scale,
                shadowColor: isPin ? '#F59E0B' : (isRoot ? '#185FA5' : 'transparent'),
                shadowOpacity: isPin ? 0.55 : (isRoot ? 0.2 : 0),
                shadowRadius: isPin ? 10 * tf.scale : 4 * tf.scale,
                shadowOffset: { width: 0, height: 0 },
                elevation: isPin ? 8 : (isRoot ? 3 : 1),
                opacity: onPath ? 1 : 0.75,
              }]}
            >
              <View style={[styles.nodeInner, { padding: 7 * tf.scale }]}>
                {isPin && <Text style={[styles.pinLabel, { fontSize: clamp(9 * tf.scale, 6, 11) }]}>◆ センターピン</Text>}
                <View style={styles.nodeTopRow}>
                  <View style={[styles.nodeBadge, { backgroundColor: colors.badge, paddingHorizontal: 5*tf.scale, paddingVertical: 1.5*tf.scale, borderRadius: 3*tf.scale }]}>
                    <Text style={[styles.nodeBadgeText, { color: colors.badgeTx, fontSize: clamp(8*tf.scale, 5, 10) }]}>
                      {isRoot ? '問い' : TYPE_LABEL[node.nodeType]}
                    </Text>
                  </View>
                  <Text style={[styles.nodeWeight, { fontSize: clamp(10*tf.scale, 7, 13), color: isPin ? '#D97706' : '#64748B' }]}>
                    {Math.round(w)}%
                  </Text>
                </View>
                <Text style={[styles.nodeText, { fontSize: clamp(11*tf.scale, 7, 14), color: isPin ? '#92400E' : '#1C2B3A', marginTop: 3*tf.scale }]} numberOfLines={2} ellipsizeMode="tail">
                  {node.text || '（空）'}
                </Text>
                {node.comment ? (
                  <Text style={[styles.nodeComment, { fontSize: clamp(8*tf.scale, 5, 9) }]} numberOfLines={1}>💬 {node.comment}</Text>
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
          const x1 = fp.x + NODE_W, y1 = fp.y + NODE_H / 2;
          const x2 = tp.x,          y2 = tp.y + NODE_H / 2;
          const bx = ((x1 + x2) / 2) * tf.scale + tf.x;
          const by = ((y1 + y2) / 2) * tf.scale + tf.y;
          const hasEdgeComment = !!childNode.edgeComment;
          const onPath = !hasPath || (pathIds.has(from) && pathIds.has(to));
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
              style={[styles.edgeBubble, {
                left: bx - bubbleSize / 2, top: by - bubbleSize / 2,
                width: bubbleSize, height: bubbleSize, borderRadius: bubbleSize / 2,
                opacity: onPath ? (hasEdgeComment ? 1 : 0.35) : 0.15,
                backgroundColor: hasEdgeComment ? '#FEF3C7' : '#F1F5F9',
                borderColor: hasEdgeComment ? '#F59E0B' : '#CBD5E1',
                borderWidth: hasEdgeComment ? 1.5 : 1,
              }]}
            >
              <Text style={[styles.edgeBubbleIcon, { fontSize: clamp(10*tf.scale, 7, 13) }]}>
                {hasEdgeComment ? '💬' : '＋'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* 凡例 */}
      <View style={styles.legend}>
        {(['variable', 'constant', 'unset'] as NodeType[]).map(nt => (
          <View key={nt} style={styles.legItem}>
            <View style={[styles.legDot, { backgroundColor: THEME[nt].bdr1 }]} />
            <Text style={styles.legText}>{TYPE_LABEL[nt]}</Text>
          </View>
        ))}
        <View style={styles.legItem}><Text style={styles.legPin}>◆</Text><Text style={styles.legText}>センターピン</Text></View>
        {cpId && <View style={styles.legItem}><Text style={[styles.legText, { color: '#F59E0B' }]}>— ハイライトパス</Text></View>}
        <View style={styles.legItem}><Text style={styles.legHint}>ノードタップで操作</Text></View>
      </View>

      {/* ── ActionSheet モーダル（全プラットフォーム対応） ── */}
      <Modal
        visible={sheetActions !== null}
        transparent
        animationType="slide"
        onRequestClose={closeSheet}
      >
        <Pressable style={styles.sheetOverlay} onPress={closeSheet}>
          <View style={styles.sheetContainer} onStartShouldSetResponder={() => true}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{sheetTitle}</Text>
            <Text style={styles.sheetSubtitle}>操作を選択してください</Text>
            {(sheetActions ?? []).map((action, i) => (
              <TouchableOpacity
                key={i}
                style={[styles.sheetAction, action.isDestructive && styles.sheetActionDestructive]}
                onPress={action.onPress}
                activeOpacity={0.7}
              >
                <Text style={[styles.sheetActionText, action.isDestructive && styles.sheetActionTextDestructive]}>
                  {action.label}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.sheetCancel} onPress={closeSheet} activeOpacity={0.7}>
              <Text style={styles.sheetCancelText}>キャンセル</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* ── PromptModal（全プラットフォーム対応） ── */}
      <PromptModal
        visible={promptCfg !== null}
        title={promptCfg?.title ?? ''}
        message={promptCfg?.message}
        defaultValue={promptCfg?.defaultValue ?? ''}
        onConfirm={(value) => {
          const cfg = promptCfg;
          setPromptCfg(null);
          cfg?.onConfirm(value);
        }}
        onCancel={() => setPromptCfg(null)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#185FA5' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F7' },
  loadingText: { color: '#6B7B8D', fontSize: 15 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#185FA5', gap: 8 },
  backBtn: { paddingVertical: 4, minWidth: 60 },
  backBtnText: { color: 'rgba(255,255,255,0.9)', fontSize: 16, fontWeight: '500' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#fff', textAlign: 'center' },
  headerSub: { fontSize: 10, color: 'rgba(255,255,255,0.55)', marginTop: 2 },
  statsBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', backgroundColor: '#0F3F6E', paddingHorizontal: 14, paddingVertical: 7, gap: 8 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statDot: { width: 7, height: 7, borderRadius: 3.5 },
  statText: { fontSize: 11, color: 'rgba(255,255,255,0.7)', fontWeight: '500' },
  statNum: { color: '#fff', fontWeight: '700', fontSize: 13 },
  statDiv: { width: 1, height: 14, backgroundColor: 'rgba(255,255,255,0.2)' },
  statPin: { fontSize: 11, fontWeight: '700', color: '#F59E0B', flexShrink: 1, maxWidth: 120 },
  statHint: { fontSize: 10, color: 'rgba(255,255,255,0.4)', fontStyle: 'italic' },
  canvas: { flex: 1, backgroundColor: '#F0F4F8', overflow: 'hidden' },
  nodeBox: { position: 'absolute', overflow: 'hidden' },
  nodeInner: { flex: 1 },
  pinLabel: { fontWeight: '800', color: '#F59E0B', marginBottom: 2 },
  nodeTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nodeBadge: {},
  nodeBadgeText: { fontWeight: '700', letterSpacing: 0.3 },
  nodeWeight: { fontWeight: '700' },
  nodeText: { fontWeight: '500' },
  nodeComment: { color: '#92400E', marginTop: 1, fontStyle: 'italic' },
  edgeBubble: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  edgeBubbleIcon: {},
  legend: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', backgroundColor: '#F0F4F8', paddingVertical: 7, paddingHorizontal: 12, gap: 14, borderTopWidth: 1, borderTopColor: '#E2E8F0', flexWrap: 'wrap' },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legDot: { width: 8, height: 8, borderRadius: 4 },
  legPin: { fontSize: 10, color: '#F59E0B' },
  legText: { fontSize: 11, color: '#64748B', fontWeight: '500' },
  legHint: { fontSize: 10, color: '#94A3B8', fontStyle: 'italic' },
  // ActionSheet
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetContainer: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 36 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D1D9E6', alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 15, fontWeight: '700', color: '#1C2B3A', textAlign: 'center', marginBottom: 2 },
  sheetSubtitle: { fontSize: 12, color: '#8A9BB0', textAlign: 'center', marginBottom: 14 },
  sheetAction: { paddingVertical: 14, borderRadius: 10, backgroundColor: '#F7F9FC', marginBottom: 8, paddingHorizontal: 16, borderWidth: 1, borderColor: '#E8EDF3' },
  sheetActionDestructive: { backgroundColor: '#FFF5F5', borderColor: '#FECACA' },
  sheetActionText: { fontSize: 15, fontWeight: '600', color: '#1C2B3A', textAlign: 'center' },
  sheetActionTextDestructive: { color: '#DC2626' },
  sheetCancel: { paddingVertical: 14, borderRadius: 10, backgroundColor: '#F1F5F9', marginTop: 4, paddingHorizontal: 16 },
  sheetCancelText: { fontSize: 15, fontWeight: '600', color: '#6B7B8D', textAlign: 'center' },
});

export default TreeViewScreen;
