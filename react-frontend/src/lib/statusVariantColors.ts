/**
 * Couleurs des variantes de statut — mêmes teintes que les badges `.ds-status-badge--*` (index.css).
 * À utiliser seulement là où un badge ne convient pas (pastilles de filtre, listes déroulantes colorées).
 */
export type StatusVariant = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary'

export const STATUS_VARIANT_COLORS: Record<StatusVariant, { color: string; bg: string; border: string }> = {
  neutral: { color: '#6b6966', bg: '#f0efec', border: '#e5e3e0' },
  success: { color: '#1d7a4a', bg: '#e8f5ef', border: '#b8dcc8' },
  warning: { color: '#b45309', bg: '#fff8eb', border: '#f0d7a2' },
  danger: { color: '#c0392b', bg: '#fdedeb', border: '#f0c2bc' },
  info: { color: '#1a5276', bg: '#e8f1f6', border: '#b8d0e0' },
  primary: { color: '#c7541a', bg: '#fff4ed', border: '#f0c4a8' },
}
