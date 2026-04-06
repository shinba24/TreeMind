import AsyncStorage from '@react-native-async-storage/async-storage';
import { Tree, TreeNode } from '../types';

const TREES_KEY = '@treemind:trees';

// ── ID生成 ─────────────────────────────────────────────
export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ── 重要度ユーティリティ ────────────────────────────────

/**
 * 指定した兄弟グループの重要度を均等に分配する。
 * 合計が必ず 100 になるよう端数を先頭ノードに加算。
 */
export function equalizeSiblings(
  nodes: Record<string, TreeNode>,
  siblingIds: string[]
): Record<string, TreeNode> {
  const n = siblingIds.length;
  if (n === 0) return nodes;

  const base = Math.floor(100 / n);
  const extra = 100 - base * n;
  const updated = { ...nodes };

  siblingIds.forEach((id, i) => {
    if (updated[id]) {
      updated[id] = { ...updated[id], weight: base + (i < extra ? 1 : 0) };
    }
  });
  return updated;
}

/**
 * 1ノードの重要度を変更し、同一兄弟グループ内で残余を均等分配する。
 * 合計が必ず 100 になるよう最後の兄弟に端数を割り当てる。
 */
export function redistributeSiblings(
  nodes: Record<string, TreeNode>,
  changedId: string,
  newWeight: number
): Record<string, TreeNode> {
  const node = nodes[changedId];
  if (!node) return nodes;

  const siblingIds = node.parentId
    ? (nodes[node.parentId]?.childIds ?? []).filter(id => id !== changedId)
    : [];

  const clamped = Math.round(Math.min(100, Math.max(0, newWeight)));
  const updated = { ...nodes };
  updated[changedId] = { ...nodes[changedId], weight: clamped };

  if (siblingIds.length === 0) {
    // 唯一の子：100%固定
    updated[changedId] = { ...nodes[changedId], weight: 100 };
    return updated;
  }

  const remaining = 100 - clamped;
  const base = Math.floor(remaining / siblingIds.length);
  const extra = remaining - base * siblingIds.length;

  siblingIds.forEach((id, i) => {
    const w = Math.max(0, base + (i < extra ? 1 : 0));
    updated[id] = { ...nodes[id], weight: w };
  });

  return updated;
}

/**
 * ツリーロード後に重要度を初期化する。
 * 各兄弟グループの合計が100でなければ均等化する。
 */
export function initWeights(tree: Tree): Tree {
  let nodes = { ...tree.nodes };

  // ルートは兄弟なし → 100%
  if (nodes[tree.rootId]) {
    nodes[tree.rootId] = { ...nodes[tree.rootId], weight: 100 };
  }

  function process(nodeId: string): void {
    const node = nodes[nodeId];
    if (!node || !node.childIds.length) return;

    const children = node.childIds;
    const allSet = children.every(id => typeof nodes[id]?.weight === 'number');
    const total = children.reduce((s, id) => s + (nodes[id]?.weight ?? 0), 0);

    if (!allSet || Math.abs(total - 100) > 1) {
      nodes = equalizeSiblings(nodes, children);
    }
    children.forEach(process);
  }

  process(tree.rootId);
  return { ...tree, nodes };
}

// ── ノード削除（再帰） ──────────────────────────────────
export function deleteNodeRecursive(
  nodes: Record<string, TreeNode>,
  nodeId: string
): Record<string, TreeNode> {
  const updated = { ...nodes };
  const toDelete: string[] = [];

  function collect(id: string) {
    const n = updated[id];
    if (!n) return;
    toDelete.push(id);
    n.childIds.forEach(collect);
  }
  collect(nodeId);
  toDelete.forEach(id => delete updated[id]);
  return updated;
}

// ── センターピン ────────────────────────────────────────
/**
 * センターピンを特定する。
 * ルートから各分岐の最高重要度の子をたどり、末端が「変数」ならそのIDを返す。
 * 途中ノードの種別は問わない（定数の子が変数でも追跡対象）。
 */
export function findCenterPin(
  nodes: Record<string, TreeNode>,
  rootId: string
): string | null {
  const root = nodes[rootId];
  if (!root || root.childIds.length === 0) return null;

  let currentId = rootId;
  while (true) {
    const node = nodes[currentId];
    if (!node) return null;
    if (node.childIds.length === 0) {
      // 末端ノード：ルート以外で変数のみセンターピン
      return currentId !== rootId && node.nodeType === 'variable'
        ? currentId
        : null;
    }
    // 最高重要度の子へ進む
    const nextId = [...node.childIds].sort(
      (a, b) => (nodes[b]?.weight ?? 0) - (nodes[a]?.weight ?? 0)
    )[0];
    if (!nextId) return null;
    currentId = nextId;
  }
}

// ── テンプレート ────────────────────────────────────────
export interface TemplateNode {
  text: string;
  nodeType: 'variable' | 'constant' | 'unset';
  children?: TemplateNode[];
}

export interface TreeTemplate {
  id: string;
  label: string;
  description: string;
  emoji: string;
  root: TemplateNode | null; // null = 自由作成
}

/** テンプレートノードを再帰的にビルドして nodes に追加し、作成したIDを返す */
function buildNodes(
  tpl: TemplateNode,
  parentId: string | null,
  nodes: Record<string, TreeNode>
): string {
  const id = generateId();
  const childIds: string[] = [];
  for (const child of tpl.children ?? []) {
    childIds.push(buildNodes(child, id, nodes));
  }
  nodes[id] = {
    id, text: tpl.text, nodeType: tpl.nodeType,
    parentId, childIds, weight: 0,
  };
  return id;
}

export function createTreeFromTemplate(template: TreeTemplate): Tree {
  const title = template.root?.text ?? '新しいツリー';
  if (!template.root) return createNewTree(title);

  const nodes: Record<string, TreeNode> = {};
  const rootId = buildNodes(template.root, null, nodes);
  const tree: Tree = {
    id: generateId(), title, nodes, rootId,
    createdAt: Date.now(), updatedAt: Date.now(),
  };
  return initWeights(tree);
}

export const TREE_TEMPLATES: TreeTemplate[] = [
  {
    id: 'sales',
    label: '売上を上げるには',
    description: '売上＝客数×客単価を分解',
    emoji: '📈',
    root: {
      text: '売上を上げるには', nodeType: 'unset', children: [
        {
          text: '客数を増やす', nodeType: 'variable', children: [
            { text: '新規客を獲得する', nodeType: 'variable' },
            { text: 'リピーターを増やす', nodeType: 'variable' },
          ],
        },
        {
          text: '客単価を上げる', nodeType: 'variable', children: [
            { text: '高単価商品を売る', nodeType: 'variable' },
            { text: '追加購入・アップセル', nodeType: 'variable' },
          ],
        },
      ],
    },
  },
  {
    id: 'hiring',
    label: '採用を強化するには',
    description: '認知→応募→選考→内定承諾のフェーズ別分解',
    emoji: '🤝',
    root: {
      text: '採用を強化するには', nodeType: 'unset', children: [
        {
          text: '認知を広げる', nodeType: 'variable', children: [
            { text: 'SNS・求人媒体の露出強化', nodeType: 'variable' },
            { text: '採用ブランディング', nodeType: 'variable' },
          ],
        },
        {
          text: '応募を増やす', nodeType: 'variable', children: [
            { text: '求人票の訴求力向上', nodeType: 'variable' },
            { text: 'エージェント・リファラル活用', nodeType: 'variable' },
          ],
        },
        {
          text: '選考通過率を上げる', nodeType: 'variable', children: [
            { text: '面接設計の見直し', nodeType: 'variable' },
            { text: '選考スピード向上', nodeType: 'variable' },
          ],
        },
        {
          text: '内定承諾率を上げる', nodeType: 'variable', children: [
            { text: 'オファー条件の改善', nodeType: 'variable' },
            { text: '候補者フォロー強化', nodeType: 'variable' },
          ],
        },
      ],
    },
  },
  {
    id: 'cost',
    label: 'コスト削減するには',
    description: '固定費・変動費の構造分解',
    emoji: '💰',
    root: {
      text: 'コスト削減するには', nodeType: 'unset', children: [
        {
          text: '固定費を削減する', nodeType: 'variable', children: [
            { text: '家賃・設備費の見直し', nodeType: 'variable' },
            { text: '人件費の最適化', nodeType: 'variable' },
            { text: 'システム・ツール費削減', nodeType: 'variable' },
          ],
        },
        {
          text: '変動費を削減する', nodeType: 'variable', children: [
            { text: '仕入れ・原材料費削減', nodeType: 'variable' },
            { text: '外注・業務委託費削減', nodeType: 'variable' },
            { text: '広告宣伝費の効率化', nodeType: 'variable' },
          ],
        },
      ],
    },
  },
  {
    id: 'newbiz',
    label: '新規事業を立ち上げるには',
    description: '市場・顧客・競合・自社の4軸分解',
    emoji: '🚀',
    root: {
      text: '新規事業を立ち上げるには', nodeType: 'unset', children: [
        {
          text: '市場機会を把握する', nodeType: 'variable', children: [
            { text: '市場規模・成長性', nodeType: 'unset' },
            { text: 'トレンド・タイミング', nodeType: 'unset' },
          ],
        },
        {
          text: '顧客ニーズを理解する', nodeType: 'variable', children: [
            { text: 'ターゲット顧客の課題', nodeType: 'unset' },
            { text: '解決策へのニーズ検証', nodeType: 'unset' },
          ],
        },
        {
          text: '競合環境を分析する', nodeType: 'variable', children: [
            { text: '競合の強み・弱み', nodeType: 'unset' },
            { text: '自社の差別化ポイント', nodeType: 'unset' },
          ],
        },
        {
          text: '実行力を確認する', nodeType: 'variable', children: [
            { text: '活用できる既存資産', nodeType: 'unset' },
            { text: '実行スピード・体制', nodeType: 'unset' },
          ],
        },
      ],
    },
  },
  {
    id: 'blank',
    label: '自由作成',
    description: 'テンプレートなしで自由に作成',
    emoji: '✏️',
    root: null,
  },
];

// ── ツリー CRUD ─────────────────────────────────────────
export function createNewTree(title: string): Tree {
  const rootId = generateId();
  const rootNode: TreeNode = {
    id: rootId,
    text: title,
    nodeType: 'unset',
    parentId: null,
    childIds: [],
    weight: 100,
  };
  return {
    id: generateId(),
    title,
    nodes: { [rootId]: rootNode },
    rootId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export async function getTrees(): Promise<Tree[]> {
  try {
    const json = await AsyncStorage.getItem(TREES_KEY);
    return json ? JSON.parse(json) : [];
  } catch {
    return [];
  }
}

export async function getTree(id: string): Promise<Tree | null> {
  const trees = await getTrees();
  return trees.find(t => t.id === id) ?? null;
}

export async function saveTree(tree: Tree): Promise<void> {
  const trees = await getTrees();
  const idx = trees.findIndex(t => t.id === tree.id);
  const updated = { ...tree, updatedAt: Date.now() };
  if (idx >= 0) trees[idx] = updated;
  else trees.unshift(updated);
  await AsyncStorage.setItem(TREES_KEY, JSON.stringify(trees));
}

export async function deleteTree(id: string): Promise<void> {
  const trees = await getTrees();
  await AsyncStorage.setItem(
    TREES_KEY,
    JSON.stringify(trees.filter(t => t.id !== id))
  );
}
