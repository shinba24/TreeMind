import React, { useState, useCallback, useRef } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, Animated,
  StyleSheet, Alert, SafeAreaView, StatusBar,
  Modal, ScrollView, Platform, useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList, Tree } from '../types';
import {
  getTrees, deleteTree, createNewTree, saveTree,
  TREE_TEMPLATES, TreeTemplate, createTreeFromTemplate,
} from '../storage/treeStorage';
import PromptModal from '../components/PromptModal';
import { useTheme } from '../context/ThemeContext';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'Home'>;
};

interface PromptConfig {
  title: string;
  message?: string;
  defaultValue?: string;
  onConfirm: (value: string) => void;
}

function getNodeStats(tree: Tree) {
  const nodes = Object.values(tree.nodes);
  return {
    total:     nodes.length,
    variables: nodes.filter(n => n.nodeType === 'variable').length,
    constants: nodes.filter(n => n.nodeType === 'constant').length,
  };
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

// カードにホバー効果を付けるラッパー
const HoverCard: React.FC<{
  onPress: () => void;
  onLongPress: () => void;
  children: React.ReactNode;
  style: object;
}> = ({ onPress, onLongPress, children, style }) => {
  const anim = useRef(new Animated.Value(0)).current;
  const webHandlers = Platform.OS === 'web' ? {
    onMouseEnter: () => Animated.spring(anim, { toValue: 1, useNativeDriver: false, speed: 22, bounciness: 2 }).start(),
    onMouseLeave: () => Animated.spring(anim, { toValue: 0, useNativeDriver: false, speed: 22, bounciness: 0 }).start(),
  } as any : {};
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  const elevation  = anim.interpolate({ inputRange: [0, 1], outputRange: [2, 8] });
  return (
    <Animated.View style={[style, { transform: [{ translateY }], elevation }]} {...webHandlers}>
      <TouchableOpacity onPress={onPress} onLongPress={onLongPress} activeOpacity={0.82} style={{ flex: 1 }}>
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
};

const HomeScreen: React.FC<Props> = ({ navigation }) => {
  const { theme, isDark, toggle } = useTheme();
  const { width } = useWindowDimensions();
  const [trees, setTrees]                   = useState<Tree[]>([]);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [promptConfig, setPromptConfig]     = useState<PromptConfig | null>(null);

  // カラム数: desktop≥1024→3, tablet≥640→2, mobile→1
  const cols = width >= 1024 ? 3 : width >= 640 ? 2 : 1;

  useFocusEffect(useCallback(() => { getTrees().then(setTrees); }, []));

  const showPrompt = (cfg: PromptConfig) => setPromptConfig(cfg);

  const handleCreate = () => {
    showPrompt({
      title: '新しいツリーを作成',
      message: '課題・問いを入力してください',
      defaultValue: '',
      onConfirm: (title) => {
        if (!title.trim()) return;
        const tree = createNewTree(title.trim());
        saveTree(tree).then(() => navigation.navigate('TreeEdit', { treeId: tree.id }));
      },
    });
  };

  const handleSelectTemplate = (template: TreeTemplate) => {
    setShowTemplateModal(false);
    if (template.root === null) { handleCreate(); return; }
    showPrompt({
      title: `「${template.label}」で作成`,
      message: 'タイトルを編集できます',
      defaultValue: template.label,
      onConfirm: (title) => {
        if (!title.trim()) return;
        const base = createTreeFromTemplate(template);
        const tree = {
          ...base,
          title: title.trim(),
          nodes: { ...base.nodes, [base.rootId]: { ...base.nodes[base.rootId], text: title.trim() } },
        };
        saveTree(tree).then(() => navigation.navigate('TreeEdit', { treeId: tree.id }));
      },
    });
  };

  const handleDelete = (tree: Tree) => {
    Alert.alert(
      'ツリーを削除',
      `「${tree.title}」を削除しますか？`,
      [
        { text: 'キャンセル', style: 'cancel' },
        {
          text: '削除', style: 'destructive',
          onPress: async () => {
            await deleteTree(tree.id);
            setTrees(prev => prev.filter(t => t.id !== tree.id));
          },
        },
      ]
    );
  };

  const renderItem = ({ item, index }: { item: Tree; index: number }) => {
    const stats = getNodeStats(item);
    return (
      <HoverCard
        style={[
          styles.card,
          {
            backgroundColor: theme.surface,
            borderColor: theme.border,
            shadowColor: theme.shadow,
            // グリッドの余白
            marginRight: cols > 1 && (index + 1) % cols !== 0 ? 12 : 0,
            flex: 1,
          },
        ]}
        onPress={() => navigation.navigate('TreeEdit', { treeId: item.id })}
        onLongPress={() => handleDelete(item)}
      >
        {/* カードヘッダー */}
        <View style={[styles.cardHeader, { borderBottomColor: theme.border }]}>
          <View style={[styles.cardIconWrap, { backgroundColor: theme.primarySurface }]}>
            <Text style={styles.cardIconText}>🌲</Text>
          </View>
          <View style={[styles.cardDateBadge, { backgroundColor: theme.bg }]}>
            <Text style={[styles.cardDate, { color: theme.textMuted }]}>{formatDate(item.updatedAt)}</Text>
          </View>
        </View>

        {/* タイトル */}
        <View style={styles.cardBody}>
          <Text style={[styles.cardTitle, { color: theme.text }]} numberOfLines={2}>{item.title}</Text>

          {/* 統計バッジ */}
          <View style={styles.cardStats}>
            <View style={[styles.statChip, { backgroundColor: '#FFFBEB' }]}>
              <View style={[styles.statDot, { backgroundColor: '#F59E0B' }]} />
              <Text style={[styles.statChipText, { color: '#92400E' }]}>変数 {stats.variables}</Text>
            </View>
            <View style={[styles.statChip, { backgroundColor: '#EFF6FF' }]}>
              <View style={[styles.statDot, { backgroundColor: '#3B82F6' }]} />
              <Text style={[styles.statChipText, { color: '#1D4ED8' }]}>定数 {stats.constants}</Text>
            </View>
            <View style={[styles.statChip, { backgroundColor: theme.bg }]}>
              <Text style={[styles.statChipText, { color: theme.textMuted }]}>{stats.total} ノード</Text>
            </View>
          </View>
        </View>

        {/* 矢印 */}
        <View style={[styles.cardFooter, { borderTopColor: theme.border }]}>
          <Text style={[styles.cardFooterText, { color: theme.textMuted }]}>編集画面を開く</Text>
          <Text style={[styles.cardArrow, { color: theme.primary }]}>→</Text>
        </View>
      </HoverCard>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.headerBg }]}>
      <StatusBar barStyle="light-content" />

      {/* ヘッダー */}
      <View style={[styles.header, { backgroundColor: theme.headerBg }]}>
        <View>
          <Text style={styles.headerTitle}>TreeMind</Text>
          <Text style={[styles.headerSubtitle, { color: 'rgba(255,255,255,0.55)' }]}>ロジックツリー分析</Text>
        </View>
        <View style={styles.headerRight}>
          {trees.length > 0 && (
            <View style={[styles.treeCountBadge, { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
              <Text style={styles.treeCountText}>{trees.length} ツリー</Text>
            </View>
          )}
          {/* ダークモードトグル */}
          <TouchableOpacity
            style={[styles.themeToggle, { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.2)' }]}
            onPress={toggle}
            activeOpacity={0.75}
          >
            <Text style={styles.themeToggleText}>{isDark ? '☀' : '🌙'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* コンテンツエリア */}
      <View style={[styles.content, { backgroundColor: theme.bg }]}>
        {trees.length === 0 ? (
          /* ── 空状態 ── */
          <View style={styles.empty}>
            <View style={[styles.emptyIconWrap, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={styles.emptyIcon}>🌱</Text>
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>ツリーがありません</Text>
            <Text style={[styles.emptyDesc, { color: theme.textSecondary }]}>
              課題や問いをロジックツリーで{'\n'}構造化・分解しましょう
            </Text>
            <View style={styles.emptyActions}>
              <TouchableOpacity
                style={[styles.emptyBtn, { backgroundColor: theme.primary }]}
                onPress={handleCreate}
                activeOpacity={0.85}
              >
                <Text style={[styles.emptyBtnText, { color: theme.primaryText }]}>＋ 自由に作成する</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.emptyBtnOutline, { borderColor: theme.primary }]}
                onPress={() => setShowTemplateModal(true)}
                activeOpacity={0.75}
              >
                <Text style={[styles.emptyBtnOutlineText, { color: theme.primary }]}>テンプレートから作成</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          /* ── ツリー一覧 ── */
          <FlatList
            data={trees}
            keyExtractor={item => item.id}
            numColumns={cols}
            key={cols}  // numColumns 変更時にリスト再構築
            renderItem={renderItem}
            contentContainerStyle={[styles.list, { paddingBottom: 120 }]}
            columnWrapperStyle={cols > 1 ? styles.columnWrapper : undefined}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={
              <Text style={[styles.listHeader, { color: theme.textMuted }]}>
                最近のツリー
              </Text>
            }
          />
        )}
      </View>

      {/* FABエリア */}
      <View style={styles.fabArea} pointerEvents="box-none">
        <TouchableOpacity
          style={[styles.templateBtn, { backgroundColor: theme.surface, borderColor: theme.border }] as any}
          onPress={() => setShowTemplateModal(true)}
          activeOpacity={0.8}
        >
          <Text style={[styles.templateBtnText, { color: theme.primary }]}>テンプレート</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.fab, { backgroundColor: theme.primary, shadowColor: theme.primary }]}
          onPress={handleCreate}
          activeOpacity={0.85}
        >
          <Text style={styles.fabText}>＋</Text>
        </TouchableOpacity>
      </View>

      {/* ── テンプレート選択モーダル ── */}
      <Modal
        visible={showTemplateModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowTemplateModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowTemplateModal(false)}
        >
          <View style={[styles.modalSheet, { backgroundColor: theme.surface }]} onStartShouldSetResponder={() => true}>
            <View style={[styles.modalHandle, { backgroundColor: theme.borderStrong }]} />
            <Text style={[styles.modalTitle, { color: theme.text }]}>テンプレートから作成</Text>
            <Text style={[styles.modalSubtitle, { color: theme.textMuted }]}>課題に合ったテンプレートを選択してください</Text>
            <ScrollView showsVerticalScrollIndicator={false} style={{ marginTop: 14 }}>
              {TREE_TEMPLATES.map(tpl => (
                <TouchableOpacity
                  key={tpl.id}
                  style={[styles.tplCard, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  onPress={() => handleSelectTemplate(tpl)}
                  activeOpacity={0.75}
                >
                  <View style={[styles.tplIconWrap, { backgroundColor: theme.surface }]}>
                    <Text style={styles.tplEmoji}>{tpl.emoji}</Text>
                  </View>
                  <View style={styles.tplBody}>
                    <Text style={[styles.tplLabel, { color: theme.text }]}>{tpl.label}</Text>
                    <Text style={[styles.tplDesc, { color: theme.textMuted }]}>{tpl.description}</Text>
                  </View>
                  <Text style={[styles.tplArrow, { color: theme.primary }]}>›</Text>
                </TouchableOpacity>
              ))}
              <View style={{ height: 28 }} />
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* PromptModal */}
      <PromptModal
        visible={promptConfig !== null}
        title={promptConfig?.title ?? ''}
        message={promptConfig?.message}
        defaultValue={promptConfig?.defaultValue ?? ''}
        onConfirm={(value) => {
          const cfg = promptConfig;
          setPromptConfig(null);
          cfg?.onConfirm(value);
        }}
        onCancel={() => setPromptConfig(null)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  // Header
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 10, paddingBottom: 18,
  },
  headerTitle: { fontSize: 26, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.5 },
  headerSubtitle: { fontSize: 12, marginTop: 2, letterSpacing: 0.3 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  treeCountBadge: {
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
  },
  treeCountText: { fontSize: 12, color: 'rgba(255,255,255,0.8)', fontWeight: '600' },
  themeToggle: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1,
  },
  themeToggleText: { fontSize: 17 },
  // Content
  content: { flex: 1 },
  // List
  list: { padding: 16 },
  columnWrapper: { gap: 12, marginBottom: 12 },
  listHeader: { fontSize: 11, fontWeight: '700', letterSpacing: 1, marginBottom: 14, textTransform: 'uppercase' },
  // Card
  card: {
    borderRadius: 14, borderWidth: 1, marginBottom: 12,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.07, shadowRadius: 8,
    overflow: 'hidden',
  },
  cardHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1,
  },
  cardIconWrap: {
    width: 34, height: 34, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center',
  },
  cardIconText: { fontSize: 18 },
  cardDateBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  cardDate: { fontSize: 11, fontWeight: '500' },
  cardBody: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12, gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '700', lineHeight: 21 },
  cardStats: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  statChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  statDot: { width: 6, height: 6, borderRadius: 3 },
  statChipText: { fontSize: 11, fontWeight: '600' },
  cardFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 9, borderTopWidth: 1,
  },
  cardFooterText: { fontSize: 11, fontWeight: '500' },
  cardArrow: { fontSize: 16, fontWeight: '700' },
  // Empty state
  empty: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 40, paddingBottom: 60, gap: 14,
  },
  emptyIconWrap: {
    width: 80, height: 80, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, marginBottom: 4,
    shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  emptyIcon: { fontSize: 42 },
  emptyTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 22 },
  emptyActions: { gap: 10, width: '100%', maxWidth: 280, marginTop: 4 },
  emptyBtn: {
    paddingHorizontal: 28, paddingVertical: 14, borderRadius: 14,
    alignItems: 'center',
    shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  emptyBtnText: { fontWeight: '700', fontSize: 15 },
  emptyBtnOutline: {
    paddingHorizontal: 28, paddingVertical: 13, borderRadius: 14,
    alignItems: 'center', borderWidth: 1.5,
  },
  emptyBtnOutlineText: { fontWeight: '700', fontSize: 15 },
  // FABs
  fabArea: {
    position: 'absolute', bottom: 28, right: 20,
    flexDirection: 'row', alignItems: 'center', gap: 12,
  },
  fab: {
    width: 56, height: 56, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 14,
    elevation: 10,
  },
  fabText: { color: '#FFFFFF', fontSize: 26, fontWeight: '300', lineHeight: 30, marginTop: -2 },
  templateBtn: {
    paddingHorizontal: 18, paddingVertical: 14, borderRadius: 14,
    borderWidth: 1.5,
    shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  templateBtnText: { fontSize: 13, fontWeight: '700' },
  // Template modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 44, maxHeight: '88%',
  },
  modalHandle: {
    width: 44, height: 4, borderRadius: 2,
    alignSelf: 'center', marginBottom: 18,
  },
  modalTitle: { fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  modalSubtitle: { fontSize: 13, marginTop: 4 },
  tplCard: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: 14, padding: 14, marginBottom: 10, gap: 12, borderWidth: 1,
  },
  tplIconWrap: {
    width: 46, height: 46, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  tplEmoji: { fontSize: 24 },
  tplBody: { flex: 1 },
  tplLabel: { fontSize: 15, fontWeight: '700', marginBottom: 3 },
  tplDesc: { fontSize: 12, lineHeight: 17 },
  tplArrow: { fontSize: 22, fontWeight: '300' },
});

export default HomeScreen;
