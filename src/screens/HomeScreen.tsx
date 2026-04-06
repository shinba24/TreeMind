import React, { useState, useCallback } from 'react';
import {
  View, Text, FlatList, TouchableOpacity,
  StyleSheet, Alert, SafeAreaView, StatusBar,
  Modal, ScrollView,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList, Tree } from '../types';
import {
  getTrees, deleteTree, createNewTree, saveTree,
  TREE_TEMPLATES, TreeTemplate, createTreeFromTemplate,
} from '../storage/treeStorage';
import PromptModal from '../components/PromptModal';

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
    total: nodes.length,
    variables: nodes.filter(n => n.nodeType === 'variable').length,
    constants:  nodes.filter(n => n.nodeType === 'constant').length,
  };
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

const HomeScreen: React.FC<Props> = ({ navigation }) => {
  const [trees, setTrees] = useState<Tree[]>([]);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [promptConfig, setPromptConfig] = useState<PromptConfig | null>(null);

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
    if (template.root === null) {
      handleCreate();
      return;
    }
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

  const renderItem = ({ item }: { item: Tree }) => {
    const stats = getNodeStats(item);
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => navigation.navigate('TreeEdit', { treeId: item.id })}
        onLongPress={() => handleDelete(item)}
        activeOpacity={0.7}
      >
        <View style={styles.cardLeft}>
          <View style={styles.cardIcon}><Text style={styles.cardIconText}>🌲</Text></View>
        </View>
        <View style={styles.cardBody}>
          <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
          <View style={styles.cardMeta}>
            <View style={styles.statBadge}>
              <View style={[styles.statDot, { backgroundColor: '#F59E0B' }]} />
              <Text style={styles.statText}>変数 {stats.variables}</Text>
            </View>
            <View style={styles.statBadge}>
              <View style={[styles.statDot, { backgroundColor: '#60A5FA' }]} />
              <Text style={styles.statText}>定数 {stats.constants}</Text>
            </View>
            <Text style={styles.statDate}>{formatDate(item.updatedAt)}</Text>
          </View>
        </View>
        <Text style={styles.cardArrow}>›</Text>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#185FA5" />
      <View style={styles.header}>
        <Text style={styles.headerTitle}>TreeMind</Text>
        <Text style={styles.headerSubtitle}>ロジックツリー分析</Text>
      </View>

      {trees.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyIcon}>🌱</Text>
          <Text style={styles.emptyTitle}>ツリーがありません</Text>
          <Text style={styles.emptyDesc}>
            課題や問いをロジックツリーで{'\n'}構造化・分解しましょう
          </Text>
          <TouchableOpacity style={styles.emptyBtn} onPress={handleCreate}>
            <Text style={styles.emptyBtnText}>自由に作成する</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.emptyBtn, styles.emptyBtnOutline]}
            onPress={() => setShowTemplateModal(true)}
          >
            <Text style={styles.emptyBtnOutlineText}>テンプレートから作成</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={trees}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <Text style={styles.listHeader}>{trees.length}件のツリー</Text>
          }
        />
      )}

      <TouchableOpacity style={styles.fab} onPress={handleCreate} activeOpacity={0.85}>
        <Text style={styles.fabText}>＋</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.templateBtn}
        onPress={() => setShowTemplateModal(true)}
        activeOpacity={0.85}
      >
        <Text style={styles.templateBtnText}>テンプレート</Text>
      </TouchableOpacity>

      {/* テンプレート選択モーダル */}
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
          <View style={styles.modalSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>テンプレートから作成</Text>
            <Text style={styles.modalSubtitle}>課題に合ったテンプレートを選択してください</Text>
            <ScrollView showsVerticalScrollIndicator={false} style={{ marginTop: 12 }}>
              {TREE_TEMPLATES.map(tpl => (
                <TouchableOpacity
                  key={tpl.id}
                  style={styles.tplCard}
                  onPress={() => handleSelectTemplate(tpl)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.tplEmoji}>{tpl.emoji}</Text>
                  <View style={styles.tplBody}>
                    <Text style={styles.tplLabel}>{tpl.label}</Text>
                    <Text style={styles.tplDesc}>{tpl.description}</Text>
                  </View>
                  <Text style={styles.tplArrow}>›</Text>
                </TouchableOpacity>
              ))}
              <View style={{ height: 24 }} />
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 汎用テキスト入力モーダル（全プラットフォーム対応） */}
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
  safe: { flex: 1, backgroundColor: '#185FA5' },
  header: { backgroundColor: '#185FA5', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 },
  headerTitle: { fontSize: 26, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.5 },
  headerSubtitle: { fontSize: 13, color: 'rgba(255,255,255,0.7)', marginTop: 2, letterSpacing: 0.5 },
  list: { backgroundColor: '#EEF2F7', padding: 16, paddingBottom: 120, minHeight: '100%' },
  listHeader: { fontSize: 12, color: '#8A9BB0', letterSpacing: 0.5, marginBottom: 10, fontWeight: '600' },
  card: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#FFFFFF', borderRadius: 12, marginBottom: 10, padding: 14,
    shadowColor: '#185FA5', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08, shadowRadius: 6, elevation: 3,
  },
  cardLeft: { marginRight: 12 },
  cardIcon: {
    width: 40, height: 40, borderRadius: 10,
    backgroundColor: '#EEF4FF', alignItems: 'center', justifyContent: 'center',
  },
  cardIconText: { fontSize: 20 },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#1C2B3A', marginBottom: 6, lineHeight: 20 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  statBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statDot: { width: 6, height: 6, borderRadius: 3 },
  statText: { fontSize: 11, color: '#6B7B8D', fontWeight: '500' },
  statDate: { fontSize: 11, color: '#A0ADB8', marginLeft: 4 },
  cardArrow: { fontSize: 22, color: '#C0CAD6', fontWeight: '300', marginLeft: 8 },
  empty: {
    flex: 1, backgroundColor: '#EEF2F7',
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 40, paddingBottom: 60, gap: 12,
  },
  emptyIcon: { fontSize: 56, marginBottom: 4 },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: '#1C2B3A' },
  emptyDesc: { fontSize: 14, color: '#6B7B8D', textAlign: 'center', lineHeight: 22 },
  emptyBtn: { backgroundColor: '#185FA5', paddingHorizontal: 28, paddingVertical: 13, borderRadius: 24 },
  emptyBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  emptyBtnOutline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: '#185FA5' },
  emptyBtnOutlineText: { color: '#185FA5', fontWeight: '700', fontSize: 15 },
  fab: {
    position: 'absolute', bottom: 32, right: 24,
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: '#185FA5', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#185FA5', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 10, elevation: 8,
  },
  fabText: { color: '#FFFFFF', fontSize: 26, fontWeight: '300', lineHeight: 30, marginTop: -2 },
  templateBtn: {
    position: 'absolute', bottom: 32, right: 92,
    paddingHorizontal: 16, paddingVertical: 14, borderRadius: 28,
    backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#185FA5',
    shadowColor: '#185FA5', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15, shadowRadius: 6, elevation: 4,
  },
  templateBtnText: { color: '#185FA5', fontSize: 13, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40, maxHeight: '85%',
  },
  modalHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: '#D1D9E6', alignSelf: 'center', marginBottom: 16,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#1C2B3A' },
  modalSubtitle: { fontSize: 13, color: '#8A9BB0', marginTop: 4 },
  tplCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#F7F9FC', borderRadius: 12,
    padding: 14, marginBottom: 10, gap: 12,
    borderWidth: 1, borderColor: '#E8EDF3',
  },
  tplEmoji: { fontSize: 28, width: 36, textAlign: 'center' },
  tplBody: { flex: 1 },
  tplLabel: { fontSize: 15, fontWeight: '700', color: '#1C2B3A', marginBottom: 2 },
  tplDesc: { fontSize: 12, color: '#8A9BB0', lineHeight: 17 },
  tplArrow: { fontSize: 22, color: '#C0CAD6', fontWeight: '300' },
});

export default HomeScreen;
