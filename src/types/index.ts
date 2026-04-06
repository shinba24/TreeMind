export type NodeType = 'variable' | 'constant' | 'unset';

export interface TreeNode {
  id: string;
  text: string;
  nodeType: NodeType;
  parentId: string | null;
  childIds: string[];
  /** 兄弟間での重要度（%）。兄弟の合計 = 100 */
  weight?: number;
  /** ノードへのコメント */
  comment?: string;
  /** 親→このノードへの接続線に表示するエッジコメント */
  edgeComment?: string;
}

export interface Tree {
  id: string;
  title: string;
  nodes: Record<string, TreeNode>;
  rootId: string;
  createdAt: number;
  updatedAt: number;
}

export type RootStackParamList = {
  Home: undefined;
  TreeEdit: { treeId: string };
  TreeView: { treeId: string };
};
