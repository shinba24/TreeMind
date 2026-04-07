export interface Theme {
  // Backgrounds
  bg: string;
  surface: string;
  surfaceHover: string;
  surfaceActive: string;
  // Borders
  border: string;
  borderStrong: string;
  // Text
  text: string;
  textSecondary: string;
  textMuted: string;
  // Brand
  primary: string;
  primaryDark: string;
  primaryText: string;
  primarySurface: string;
  // Semantic
  warning: string;
  warningBg: string;
  warningText: string;
  danger: string;
  dangerBg: string;
  success: string;
  // Layout
  headerBg: string;
  statsBg: string;
  canvasBg: string;
  shadow: string;
}

export const light: Theme = {
  bg: '#F1F5F9',
  surface: '#FFFFFF',
  surfaceHover: '#F8FAFC',
  surfaceActive: '#EFF6FF',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#94A3B8',
  primary: '#1E3A5F',
  primaryDark: '#142840',
  primaryText: '#FFFFFF',
  primarySurface: '#EFF6FF',
  warning: '#F59E0B',
  warningBg: '#FFFBEB',
  warningText: '#92400E',
  danger: '#EF4444',
  dangerBg: '#FEF2F2',
  success: '#10B981',
  headerBg: '#1E3A5F',
  statsBg: '#162D4A',
  canvasBg: '#EDF2F7',
  shadow: '#0F172A',
};

export const dark: Theme = {
  bg: '#0F172A',
  surface: '#1E293B',
  surfaceHover: '#253347',
  surfaceActive: '#1E3A5F',
  border: '#334155',
  borderStrong: '#475569',
  text: '#F1F5F9',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  primary: '#3B82F6',
  primaryDark: '#2563EB',
  primaryText: '#FFFFFF',
  primarySurface: '#1E3A5F',
  warning: '#FBBF24',
  warningBg: '#1C1206',
  warningText: '#FCD34D',
  danger: '#F87171',
  dangerBg: '#1C0A0A',
  success: '#34D399',
  headerBg: '#0A101E',
  statsBg: '#080E1A',
  canvasBg: '#0A101E',
  shadow: '#000000',
};

// ── ノード種別カラー ──────────────────────────────────────
function lerpHex(a: string, b: string, t: number): string {
  const p = (hex: string, off: number) => parseInt(hex.slice(off, off + 2), 16);
  const r = Math.round(p(a, 1) + (p(b, 1) - p(a, 1)) * t);
  const g = Math.round(p(a, 3) + (p(b, 3) - p(a, 3)) * t);
  const bl = Math.round(p(a, 5) + (p(b, 5) - p(a, 5)) * t);
  return `rgb(${r},${g},${bl})`;
}

export type NodeTypeKey = 'variable' | 'constant' | 'unset';

export interface NodeTypeColors {
  bg: string;
  border: string;
  badge: string;
  badgeTx: string;
  accent: string;
}

export function getNodeTypeColors(
  nodeType: NodeTypeKey,
  weight: number,
  isDark: boolean,
): NodeTypeColors {
  const t = Math.min(1, Math.max(0, (weight ?? 0) / 100));
  if (isDark) {
    switch (nodeType) {
      case 'variable': return {
        bg:      lerpHex('#1C1206', '#2D1A06', t),
        border:  lerpHex('#92400E', '#D97706', t),
        badge:   '#2D1A06',
        badgeTx: '#FCD34D',
        accent:  '#F59E0B',
      };
      case 'constant': return {
        bg:      lerpHex('#0A1929', '#0F2540', t),
        border:  lerpHex('#1E3A5F', '#3B82F6', t),
        badge:   '#0F2540',
        badgeTx: '#93C5FD',
        accent:  '#60A5FA',
      };
      default: return {
        bg:      lerpHex('#1A2535', '#253347', t),
        border:  lerpHex('#334155', '#475569', t),
        badge:   '#273548',
        badgeTx: '#94A3B8',
        accent:  '#64748B',
      };
    }
  }
  switch (nodeType) {
    case 'variable': return {
      bg:      lerpHex('#FFFDF5', '#FDE68A', t),
      border:  lerpHex('#FDE68A', '#D97706', t),
      badge:   lerpHex('#FFFBF0', '#FEF3C7', t),
      badgeTx: lerpHex('#F9A825', '#92400E', t),
      accent:  '#F59E0B',
    };
    case 'constant': return {
      bg:      lerpHex('#F8FBFF', '#BFDBFE', t),
      border:  lerpHex('#BFDBFE', '#2563EB', t),
      badge:   lerpHex('#F0F8FF', '#DBEAFE', t),
      badgeTx: '#1D4ED8',
      accent:  '#3B82F6',
    };
    default: return {
      bg:      lerpHex('#FAFAFA', '#E5E7EB', t),
      border:  lerpHex('#E5E7EB', '#6B7280', t),
      badge:   lerpHex('#F5F5F5', '#D1D5DB', t),
      badgeTx: '#52525B',
      accent:  '#94A3B8',
    };
  }
}

export const TYPE_LABEL: Record<NodeTypeKey, string> = {
  variable: '変数',
  constant: '定数',
  unset:    '未分類',
};
