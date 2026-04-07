import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, SafeAreaView, KeyboardAvoidingView,
  Platform, Alert, TextInput, StatusBar, useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { RootStackParamList, Tree, TreeNode, NodeType } from '../types';
import {
  getTree, saveTree, generateId,
  deleteNodeRecursive, equalizeSiblings, redistributeSiblings, initWeights, findCenterPin,
} from '../storage/treeStorage';
import NodeItem from '../components/NodeItem';
import { useTheme } from '../context/ThemeContext';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'TreeEdit'>;
  route: RouteProp<RootStackParamList, 'TreeEdit'>;
};

interface FlatNode { node: TreeNode; depth: number; }

function flattenTree(nodes: Record<string, TreeNode>, nodeId: string, depth: number): FlatNode[] {
  const node = nodes[nodeId];
  if (!node) return [];
  const result: FlatNode[] = [{ node, depth }];
  const sorted = [...node.childIds].sort(
    (a, b) => (nodes[b]?.weight ?? 0) - (nodes[a]?.weight ?? 0)
  );
  for (const cid of sorted) result.push(...flattenTree(nodes, cid, depth + 1));
  return result;
}

const TYPE_CYCLE: Record<NodeType, NodeType> = {
  unset: 'variable', variable: 'constant', constant: 'unset',
};

const MAX_HISTORY = 20;

const TreeEditScreen: React.FC<Props> = ({ navigation, route }) => {
  const { treeId } = route.params;
  const { theme, isDark, toggle } = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 900;

  const [tree, setTree]           = useState<Tree | null>(null);
  const [newNodeId, setNewNodeId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft]     = useState('');

  const treeRef = useRef<Tree | null>(null);
  useEffect(() => { treeRef.current = tree; }, [tree]);

  // ── Undo/Redo ────────────────────────────────────────
  const historyRef    = useRef<Tree[]>([]);
  const historyIdxRef = useRef(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const textDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushHistory = useCallback((t: Tree) => {
    const h = historyRef.current.slice(0, historyIdxRef.current + 1);
    h.push(t);
    if (h.length > MAX_HISTORY) h.shift();
    historyRef.current = h;
    historyIdxRef.current = h.length - 1;
    setCanUndo(h.length > 1);
    setCanRedo(false);
  }, []);

  const handleUndo = useCallback(() => {
    const idx = historyIdxRef.current;
    if (idx <= 0) return;
    const newIdx = idx - 1;
    const t = initWeights(historyRef.current[newIdx]);
    historyIdxRef.current = newIdx;
    setTree(t);
    setCanUndo(newIdx > 0);
    setCanRedo(true);
  }, []);

  const handleRedo = useCallback(() => {
    const h = historyRef.current;
    const idx = historyIdxRef.current;
    if (idx >= h.length - 1) return;
    const newIdx = idx + 1;
    const t = initWeights(h[newIdx]);
    historyIdxRef.current = newIdx;
    setTree(t);
    setCanUndo(true);
    setCanRedo(newIdx < h.length - 1);
  }, []);

  // ── データ読み込み ─────────────────────────────────────
  const isLoadedRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (isLoadedRef.current) return;
      isLoadedRef.current = true;
      getTree(treeId).then(loaded => {
        if (!loaded) return;
        const initialized = initWeights(loaded);
        setTree(initialized);
        setTitleDraft(initialized.title);
        historyRef.current = [initialized];
        historyIdxRef.current = 0;
        setCanUndo(false);
        setCanRedo(false);
      });
      return () => { isLoadedRef.current = false; };
    }, [treeId])
  );

  // ── 自動保存 ──────────────────────────────────────────
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!tree) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => { saveTree(tree); }, 500);
    return () => { if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current); };
  }, [tree]);

  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      if (treeRef.current) saveTree(treeRef.current);
    });
    return unsub;
  }, [navigation]);

  // ── ノード操作 ────────────────────────────────────────
  const updateNode = useCallback((nodeId: string, changes: Partial<TreeNode>) => {
    const prev = treeRef.current;
    if (!prev) return;
    const newTree: Tree = {
      ...prev,
      nodes: { ...prev.nodes, [nodeId]: { ...prev.nodes[nodeId], ...changes } },
      updatedAt: Date.now(),
    };
    setTree(newTree);
    const isTextLike = 'text' in changes || 'comment' in changes;
    if (isTextLike) {
      if (textDebounceRef.current) clearTimeout(textDebounceRef.current);
      textDebounceRef.current = setTimeout(() => { pushHistory(newTree); textDebounceRef.current = null; }, 800);
    } else {
      if (textDebounceRef.current) { clearTimeout(textDebounceRef.current); textDebounceRef.current = null; }
      pushHistory(newTree);
    }
  }, [pushHistory]);

  const addChild = useCallback((parentId: string) => {
    const prev = treeRef.current;
    if (!prev) return;
    const newId = generateId();
    const parent = prev.nodes[parentId];
    if (!parent) return;
    const newNode: TreeNode = { id: newId, text: '', nodeType: 'unset', parentId, childIds: [], weight: 0 };
    const newSiblingIds = [...parent.childIds, newId];
    const nodesWithNew = {
      ...prev.nodes,
      [parentId]: { ...parent, childIds: newSiblingIds },
      [newId]: newNode,
    };
    const newTree: Tree = {
      ...prev,
      nodes: equalizeSiblings(nodesWithNew, newSiblingIds),
      updatedAt: Date.now(),
    };
    setTree(newTree);
    pushHistory(newTree);
    setNewNodeId(newId);
  }, [pushHistory]);

  const deleteNode = useCallback((nodeId: string) => {
    const prev = treeRef.current;
    if (!prev) return;
    const node = prev.nodes[nodeId];
    if (!node || !node.parentId) return;
    const parent = prev.nodes[node.parentId];
    const remaining = parent.childIds.filter(id => id !== nodeId);
    let updated = deleteNodeRecursive(prev.nodes, nodeId);
    updated[node.parentId] = { ...updated[node.parentId], childIds: remaining };
    if (remaining.length > 0) updated = equalizeSiblings(updated, remaining);
    const newTree: Tree = { ...prev, nodes: updated, updatedAt: Date.now() };
    setTree(newTree);
    pushHistory(newTree);
  }, [pushHistory]);

  const cycleType = useCallback((nodeId: string) => {
    const prev = treeRef.current;
    if (!prev) return;
    const node = prev.nodes[nodeId];
    const newTree: Tree = {
      ...prev,
      nodes: { ...prev.nodes, [nodeId]: { ...node, nodeType: TYPE_CYCLE[node.nodeType] } },
      updatedAt: Date.now(),
    };
    setTree(newTree);
    pushHistory(newTree);
  }, [pushHistory]);

  const setWeight = useCallback((nodeId: string, newWeight: number) => {
    const prev = treeRef.current;
    if (!prev) return;
    const newTree: Tree = {
      ...prev,
      nodes: redistributeSiblings(prev.nodes, nodeId, newWeight),
      updatedAt: Date.now(),
    };
    setTree(newTree);
    if (textDebounceRef.current) clearTimeout(textDebounceRef.current);
    textDebounceRef.current = setTimeout(() => { pushHistory(newTree); textDebounceRef.current = null; }, 500);
  }, [pushHistory]);

  const commitTitle = () => {
    const prev = treeRef.current;
    if (!titleDraft.trim()) { setTitleDraft(prev?.title ?? ''); setEditingTitle(false); return; }
    if (!prev) return;
    const root = prev.nodes[prev.rootId];
    const newTree: Tree = {
      ...prev,
      title: titleDraft.trim(),
      nodes: { ...prev.nodes, [prev.rootId]: { ...root, text: titleDraft.trim() } },
      updatedAt: Date.now(),
    };
    setTree(newTree);
    pushHistory(newTree);
    setEditingTitle(false);
  };

  const handleSave = async () => {
    if (treeRef.current) {
      await saveTree(treeRef.current);
      Alert.alert('保存完了', 'ツリーを保存しました');
    }
  };

  const handleViewTree = async () => {
    const t = treeRef.current;
    if (t) { await saveTree(t); navigation.navigate('TreeView', { treeId: t.id }); }
  };

  if (!tree) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.headerBg }]}>
        <View style={[styles.loading, { backgroundColor: theme.bg }]}>
          <Text style={[styles.loadingText, { color: theme.textMuted }]}>読み込み中...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const flatNodes    = flattenTree(tree.nodes, tree.rootId, 0);
  const allNodes     = Object.values(tree.nodes);
  const varCount     = allNodes.filter(n => n.nodeType === 'variable').length;
  const constCount   = allNodes.filter(n => n.nodeType === 'constant').length;
  const unsetCount   = allNodes.filter(n => n.nodeType === 'unset').length;
  const centerPinId  = findCenterPin(tree.nodes, tree.rootId);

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
          {editingTitle ? (
            <TextInput
              style={[styles.titleInput, { color: theme.primaryText, borderBottomColor: 'rgba(255,255,255,0.5)' }]}
              value={titleDraft}
              onChangeText={setTitleDraft}
              onBlur={commitTitle}
              onSubmitEditing={commitTitle}
              autoFocus
              returnKeyType="done"
            />
          ) : (
            <TouchableOpacity onPress={() => setEditingTitle(true)} hitSlop={{ top: 4, bottom: 4 }}>
              <Text style={styles.headerTitle} numberOfLines={1}>{tree.title}</Text>
              <Text style={[styles.headerEditHint, { color: 'rgba(255,255,255,0.45)' }]}>タップして編集</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.headerActions}>
          {/* Undo/Redo */}
          <TouchableOpacity
            style={[styles.iconBtn, !canUndo && styles.iconBtnOff]}
            onPress={handleUndo}
            disabled={!canUndo}
          >
            <Text style={[styles.iconBtnText, !canUndo && { color: 'rgba(255,255,255,0.25)' }]}>↩</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.iconBtn, !canRedo && styles.iconBtnOff]}
            onPress={handleRedo}
            disabled={!canRedo}
          >
            <Text style={[styles.iconBtnText, !canRedo && { color: 'rgba(255,255,255,0.25)' }]}>↪</Text>
          </TouchableOpacity>

          {/* テーマトグル */}
          <TouchableOpacity style={styles.iconBtn} onPress={toggle}>
            <Text style={styles.iconBtnText}>{isDark ? '☀' : '🌙'}</Text>
          </TouchableOpacity>

          {/* ビュー・保存 */}
          <TouchableOpacity
            style={[styles.headerBtn, { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.3)' }]}
            onPress={handleViewTree}
          >
            <Text style={styles.headerBtnText}>ビュー</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.headerBtn, { backgroundColor: 'rgba(255,255,255,0.22)', borderColor: 'rgba(255,255,255,0.45)' }]}
            onPress={handleSave}
          >
            <Text style={[styles.headerBtnText, { fontWeight: '700' }]}>保存</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── 統計バー ── */}
      <View style={[styles.statsBar, { backgroundColor: theme.statsBg }]}>
        {[
          { color: '#F59E0B', label: '変数', count: varCount },
          { color: '#3B82F6', label: '定数', count: constCount },
          { color: '#94A3B8', label: '未分類', count: unsetCount },
        ].map((item, i) => (
          <React.Fragment key={item.label}>
            {i > 0 && <View style={[styles.statDiv, { backgroundColor: 'rgba(255,255,255,0.15)' }]} />}
            <View style={styles.statItem}>
              <View style={[styles.statDot, { backgroundColor: item.color }]} />
              <Text style={[styles.statLabel, { color: 'rgba(255,255,255,0.65)' }]}>{item.label}</Text>
              <Text style={[styles.statCount, { color: '#fff' }]}>{item.count}</Text>
            </View>
          </React.Fragment>
        ))}
        {centerPinId && (
          <>
            <View style={[styles.statDiv, { backgroundColor: 'rgba(255,255,255,0.15)' }]} />
            <View style={[styles.pinChip, { backgroundColor: 'rgba(245,158,11,0.15)', borderColor: 'rgba(245,158,11,0.4)' }]}>
              <Text style={[styles.pinChipText, { color: '#FBBF24' }]}>
                ◆ {tree.nodes[centerPinId]?.text?.slice(0, 14) || 'センターピン'}
              </Text>
            </View>
          </>
        )}
      </View>

      {/* ── メインエリア（ワイド画面でサイドバーレイアウト） ── */}
      <View style={[styles.mainArea, { backgroundColor: theme.bg, flexDirection: isWide ? 'row' : 'column' }]}>

        {/* ノード一覧 */}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[styles.scrollContent, { paddingRight: isWide ? 8 : 14 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {flatNodes.map(({ node, depth }) => (
              <NodeItem
                key={node.id}
                node={node}
                depth={depth}
                isRoot={node.id === tree.rootId}
                isCenterPin={node.id === centerPinId}
                autoFocus={node.id === newNodeId}
                onTextChange={text => updateNode(node.id, { text })}
                onAddChild={() => addChild(node.id)}
                onDelete={() => deleteNode(node.id)}
                onCycleType={() => cycleType(node.id)}
                onWeightChange={w => setWeight(node.id, w)}
                onCommentChange={comment => updateNode(node.id, { comment })}
              />
            ))}
            <View style={{ height: 60 }} />
          </ScrollView>
        </KeyboardAvoidingView>

        {/* サイドバー（ワイド画面のみ） */}
        {isWide && (
          <View style={[styles.sidebar, { backgroundColor: theme.surface, borderLeftColor: theme.border }]}>
            {/* 凡例 */}
            <Text style={[styles.sidebarTitle, { color: theme.textMuted }]}>凡例</Text>
            {[
              { bg: '#FFFBEB', tx: '#92400E', label: '変数', desc: '変えられる要因' },
              { bg: '#EFF6FF', tx: '#1D4ED8', label: '定数', desc: '固定された制約' },
              { bg: theme.bg, tx: theme.textSecondary, label: '未分類', desc: '種別未設定' },
            ].map(item => (
              <View key={item.label} style={[styles.legendRow, { borderBottomColor: theme.border }]}>
                <View style={[styles.legendBadge, { backgroundColor: item.bg }]}>
                  <Text style={[styles.legendBadgeText, { color: item.tx }]}>{item.label}</Text>
                </View>
                <Text style={[styles.legendDesc, { color: theme.textSecondary }]}>{item.desc}</Text>
              </View>
            ))}
            <View style={[styles.legendRow, { borderBottomColor: theme.border }]}>
              <Text style={[styles.legendPin, { color: theme.warning }]}>◆</Text>
              <Text style={[styles.legendDesc, { color: theme.textSecondary }]}>センターピン（最重要変数）</Text>
            </View>

            {/* 統計サマリー */}
            <Text style={[styles.sidebarTitle, { color: theme.textMuted, marginTop: 20 }]}>統計</Text>
            <View style={[styles.summaryCard, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              {[
                { label: 'ノード数', value: allNodes.length },
                { label: '変数ノード', value: varCount },
                { label: '定数ノード', value: constCount },
                { label: '深さ', value: Math.max(...flatNodes.map(f => f.depth)) + 1 },
              ].map(item => (
                <View key={item.label} style={[styles.summaryRow, { borderBottomColor: theme.border }]}>
                  <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>{item.label}</Text>
                  <Text style={[styles.summaryValue, { color: theme.text }]}>{item.value}</Text>
                </View>
              ))}
            </View>

            <Text style={[styles.sidebarNote, { color: theme.textMuted }]}>
              ※ 重要度は兄弟ノード間で合計100%になるよう自動分配されます
            </Text>
          </View>
        )}
      </View>

      {/* モバイル用凡例（ナロー画面のみ） */}
      {!isWide && (
        <View style={[styles.legendBar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
          {[
            { bg: '#FFFBEB', tx: '#92400E', label: '変数' },
            { bg: '#EFF6FF', tx: '#1D4ED8', label: '定数' },
            { bg: theme.bg, tx: theme.textSecondary, label: '未分類' },
          ].map(item => (
            <View key={item.label} style={[styles.legendBadge, { backgroundColor: item.bg }]}>
              <Text style={[styles.legendBadgeText, { color: item.tx }]}>{item.label}</Text>
            </View>
          ))}
          <Text style={[styles.legendNote, { color: theme.textMuted }]}>バッジタップで種別変更</Text>
        </View>
      )}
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
    paddingHorizontal: 12, paddingVertical: 9, gap: 8,
  },
  backBtn: {
    width: 34, height: 34, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  backBtnText: { color: '#fff', fontSize: 22, fontWeight: '300', marginTop: -1 },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 15, fontWeight: '700', color: '#fff', textAlign: 'center' },
  headerEditHint: { fontSize: 10, textAlign: 'center', marginTop: 1 },
  titleInput: {
    fontSize: 15, fontWeight: '700', textAlign: 'center',
    borderBottomWidth: 1, minWidth: 100, paddingVertical: 2,
  },
  headerActions: { flexDirection: 'row', gap: 5, alignItems: 'center' },
  iconBtn: {
    width: 32, height: 32, borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center', justifyContent: 'center',
  },
  iconBtnOff: { backgroundColor: 'rgba(255,255,255,0.05)' },
  iconBtnText: { color: 'rgba(255,255,255,0.9)', fontSize: 15, fontWeight: '700' },
  headerBtn: {
    paddingHorizontal: 11, paddingVertical: 6,
    borderRadius: 8, borderWidth: 1,
  },
  headerBtnText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  // Stats bar
  statsBar: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 7, gap: 10, flexWrap: 'wrap',
  },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statDot: { width: 7, height: 7, borderRadius: 3.5 },
  statLabel: { fontSize: 11, fontWeight: '500' },
  statCount: { fontSize: 13, fontWeight: '700', minWidth: 16, textAlign: 'center' },
  statDiv: { width: 1, height: 14 },
  pinChip: {
    paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8, borderWidth: 1,
  },
  pinChipText: { fontSize: 11, fontWeight: '700' },
  // Main area
  mainArea: { flex: 1 },
  scrollContent: { padding: 14, paddingBottom: 60 },
  // Sidebar (desktop)
  sidebar: {
    width: 220, borderLeftWidth: 1,
    paddingHorizontal: 16, paddingVertical: 16,
  },
  sidebarTitle: {
    fontSize: 10, fontWeight: '800', letterSpacing: 1,
    textTransform: 'uppercase', marginBottom: 10,
  },
  legendRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 8, borderBottomWidth: 1,
  },
  legendBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  legendBadgeText: { fontSize: 11, fontWeight: '700' },
  legendPin: { fontSize: 14, fontWeight: '700', width: 28, textAlign: 'center' },
  legendDesc: { fontSize: 12, flex: 1 },
  summaryCard: {
    borderRadius: 10, borderWidth: 1, overflow: 'hidden',
  },
  summaryRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1,
  },
  summaryLabel: { fontSize: 12 },
  summaryValue: { fontSize: 13, fontWeight: '700' },
  sidebarNote: { fontSize: 10, fontStyle: 'italic', marginTop: 14, lineHeight: 16 },
  // Legend bar (mobile bottom)
  legendBar: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, paddingVertical: 8, gap: 8, borderTopWidth: 1, flexWrap: 'wrap',
  },
  legendNote: { fontSize: 10, fontStyle: 'italic', flex: 1, textAlign: 'right' },
});

export default TreeEditScreen;
