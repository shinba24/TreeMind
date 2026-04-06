import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, SafeAreaView, KeyboardAvoidingView,
  Platform, Alert, TextInput, StatusBar,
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
  const [tree, setTree] = useState<Tree | null>(null);
  const [newNodeId, setNewNodeId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  // treeRef は常に最新の tree を参照（mutation で使用）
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
  // isLoadedRef: 初回読み込み済みフラグ。
  // Web では PromptModal / ActionSheet の開閉でも useFocusEffect が発火するため、
  // 実際に別画面から戻ったとき（cleanup → refocus）だけ再読み込みするよう制御する。
  const isLoadedRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (isLoadedRef.current) return; // PromptModal 等による偽フォーカスを無視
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

      // 別画面へ移動したときに isLoadedRef をリセット → 戻ったとき再読み込み
      return () => { isLoadedRef.current = false; };
    }, [treeId])
  );

  // ── 自動保存（変更があるたびに storage を最新に保つ） ──
  // useFocusEffect が再発火したとき storage が古くならないよう、
  // tree 変更後 500ms で自動保存する。
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!tree) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => { saveTree(tree); }, 500);
    return () => { if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current); };
  }, [tree]);

  // ── 離脱時に即時保存 ────────────────────────────────────
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      if (treeRef.current) saveTree(treeRef.current);
    });
    return unsub;
  }, [navigation]);

  // ── ノード操作（全て treeRef.current を直接参照してから setTree）──
  // これにより setTree updater 内で副作用を起こさず、
  // React Strict Mode の二重実行による重要度破壊を防ぐ。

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
      textDebounceRef.current = setTimeout(() => {
        pushHistory(newTree);
        textDebounceRef.current = null;
      }, 800);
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
    // 重要度変更は連続タップがあるため debounce
    if (textDebounceRef.current) clearTimeout(textDebounceRef.current);
    textDebounceRef.current = setTimeout(() => {
      pushHistory(newTree);
      textDebounceRef.current = null;
    }, 500);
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
    if (treeRef.current) { await saveTree(treeRef.current); Alert.alert('保存完了', 'ツリーを保存しました'); }
  };

  const handleViewTree = async () => {
    const t = treeRef.current;
    if (t) { await saveTree(t); navigation.navigate('TreeView', { treeId: t.id }); }
  };

  if (!tree) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loading}><Text style={styles.loadingText}>読み込み中...</Text></View>
      </SafeAreaView>
    );
  }

  const flatNodes = flattenTree(tree.nodes, tree.rootId, 0);
  const allNodes  = Object.values(tree.nodes);
  const varCount   = allNodes.filter(n => n.nodeType === 'variable').length;
  const constCount = allNodes.filter(n => n.nodeType === 'constant').length;
  const unsetCount = allNodes.filter(n => n.nodeType === 'unset').length;
  const centerPinId = findCenterPin(tree.nodes, tree.rootId);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#185FA5" />

      {/* ヘッダー */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.backBtnText}>‹ 戻る</Text>
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          {editingTitle ? (
            <TextInput
              style={styles.titleInput}
              value={titleDraft}
              onChangeText={setTitleDraft}
              onBlur={commitTitle}
              onSubmitEditing={commitTitle}
              autoFocus
              returnKeyType="done"
            />
          ) : (
            <TouchableOpacity onPress={() => setEditingTitle(true)}>
              <Text style={styles.headerTitle} numberOfLines={1}>{tree.title}</Text>
              <Text style={styles.headerEditHint}>タップして編集</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.headerBtns}>
          <TouchableOpacity
            style={[styles.undoBtn, !canUndo && styles.undoBtnOff]}
            onPress={handleUndo}
            disabled={!canUndo}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text style={[styles.undoBtnText, !canUndo && styles.undoBtnTextOff]}>↩</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.undoBtn, !canRedo && styles.undoBtnOff]}
            onPress={handleRedo}
            disabled={!canRedo}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text style={[styles.undoBtnText, !canRedo && styles.undoBtnTextOff]}>↪</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.viewBtn} onPress={handleViewTree}>
            <Text style={styles.viewBtnText}>ビュー</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
            <Text style={styles.saveBtnText}>保存</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 統計バー */}
      <View style={styles.statsBar}>
        <View style={styles.statItem}>
          <View style={[styles.statDot, { backgroundColor: '#F59E0B' }]} />
          <Text style={styles.statLabel}>変数</Text>
          <Text style={styles.statCount}>{varCount}</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <View style={[styles.statDot, { backgroundColor: '#60A5FA' }]} />
          <Text style={styles.statLabel}>定数</Text>
          <Text style={styles.statCount}>{constCount}</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <View style={[styles.statDot, { backgroundColor: '#9CA3AF' }]} />
          <Text style={styles.statLabel}>未分類</Text>
          <Text style={styles.statCount}>{unsetCount}</Text>
        </View>
        {centerPinId && (
          <>
            <View style={styles.statDivider} />
            <Text style={styles.statPin} numberOfLines={1}>
              ★ {tree.nodes[centerPinId]?.text?.slice(0, 12) || 'センターピン'}
            </Text>
          </>
        )}
      </View>

      {/* ノード一覧 */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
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

          {/* 凡例 */}
          <View style={styles.legend}>
            <Text style={styles.legendTitle}>凡例</Text>
            {[
              { bg: '#FEF3C7', tx: '#D97706', label: '変数', desc: '変えられる要因' },
              { bg: '#DBEAFE', tx: '#1D4ED8', label: '定数', desc: '固定された制約' },
              { bg: '#E4E4E7', tx: '#52525B', label: '未分類', desc: '種別未設定' },
            ].map(item => (
              <View key={item.label} style={styles.legendRow}>
                <View style={[styles.legendBadge, { backgroundColor: item.bg }]}>
                  <Text style={[styles.legendBadgeText, { color: item.tx }]}>{item.label}</Text>
                </View>
                <Text style={styles.legendDesc}>{item.desc}</Text>
              </View>
            ))}
            <View style={styles.legendRow}>
              <Text style={styles.legendPin}>★</Text>
              <Text style={styles.legendDesc}>センターピン（最重要変数ノード）</Text>
            </View>
            <Text style={styles.legendNote}>
              ※ 重要度は兄弟ノード間で合計100%になるよう自動分配されます
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#185FA5' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F7' },
  loadingText: { color: '#6B7B8D', fontSize: 15 },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 8,
    backgroundColor: '#185FA5', gap: 6,
  },
  backBtn: { paddingVertical: 4 },
  backBtnText: { color: 'rgba(255,255,255,0.9)', fontSize: 16, fontWeight: '500' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 15, fontWeight: '700', color: '#fff', textAlign: 'center' },
  headerEditHint: { fontSize: 10, color: 'rgba(255,255,255,0.5)', textAlign: 'center', marginTop: 1 },
  titleInput: {
    fontSize: 15, fontWeight: '700', color: '#fff', textAlign: 'center',
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.6)',
    minWidth: 100, paddingVertical: 2,
  },
  headerBtns: { flexDirection: 'row', gap: 5, alignItems: 'center' },
  undoBtn: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)',
  },
  undoBtnOff: { backgroundColor: 'rgba(255,255,255,0.07)', borderColor: 'rgba(255,255,255,0.12)' },
  undoBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  undoBtnTextOff: { color: 'rgba(255,255,255,0.3)' },
  viewBtn: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)',
  },
  viewBtnText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  saveBtn: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)',
  },
  saveBtnText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  statsBar: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#0F3F6E',
    paddingHorizontal: 14, paddingVertical: 8, gap: 8, flexWrap: 'wrap',
  },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statDot: { width: 7, height: 7, borderRadius: 3.5 },
  statLabel: { fontSize: 11, color: 'rgba(255,255,255,0.7)', fontWeight: '500' },
  statCount: { fontSize: 13, color: '#fff', fontWeight: '700', minWidth: 16, textAlign: 'center' },
  statDivider: { width: 1, height: 14, backgroundColor: 'rgba(255,255,255,0.2)' },
  statPin: { fontSize: 11, fontWeight: '700', color: '#F59E0B', flexShrink: 1 },
  scroll: { flex: 1, backgroundColor: '#EEF2F7' },
  scrollContent: { padding: 14, paddingBottom: 80 },
  legend: {
    marginTop: 24, backgroundColor: '#fff',
    borderRadius: 10, padding: 14, gap: 8,
    borderWidth: 1, borderColor: '#D1D9E6',
  },
  legendTitle: { fontSize: 11, fontWeight: '700', color: '#8A9BB0', letterSpacing: 0.8, marginBottom: 4 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legendBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 },
  legendBadgeText: { fontSize: 11, fontWeight: '700' },
  legendPin: { fontSize: 14, color: '#F59E0B', fontWeight: '700', width: 28, textAlign: 'center' },
  legendDesc: { fontSize: 12, color: '#6B7B8D' },
  legendNote: { fontSize: 10, color: '#A0ADB8', fontStyle: 'italic', marginTop: 4 },
});

export default TreeEditScreen;
