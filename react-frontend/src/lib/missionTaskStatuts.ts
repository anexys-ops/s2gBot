/**
 * Source unique des statuts MissionTask.
 * Importer depuis ici pour garantir la cohérence de labels et couleurs
 * dans toutes les vues (labo, terrain, planning, rapports, OdM…).
 */

import { STATUS_VARIANT_COLORS, type StatusVariant } from './statusVariantColors'

export interface TaskStatutMeta {
  label: string
  variant: StatusVariant
  color: string
  bg: string
}

const TASK_STATUTS_DEF: Record<string, { label: string; variant: StatusVariant }> = {
  todo:        { label: 'Planifié', variant: 'info' },
  in_progress: { label: 'En cours', variant: 'primary' },
  paused:      { label: 'En cours', variant: 'primary' },
  frozen:      { label: 'Freeze', variant: 'neutral' },
  rescheduled: { label: 'Replanifié', variant: 'info' },
  done:        { label: 'Attente validation', variant: 'warning' },
  validated:   { label: 'Validé', variant: 'success' },
  rejected:    { label: 'Annulé', variant: 'danger' },
  confirmed:   { label: 'Confirmé', variant: 'info' },
}

/** Couleurs dérivées de la variante : identiques aux badges StatusBadge. */
export const TASK_STATUT_META: Record<string, TaskStatutMeta> = Object.fromEntries(
  Object.entries(TASK_STATUTS_DEF).map(([k, d]) => [
    k,
    { ...d, color: STATUS_VARIANT_COLORS[d.variant].color, bg: STATUS_VARIANT_COLORS[d.variant].bg },
  ]),
)

export const TASK_FILTERS = [
  { key: 'in_progress', label: 'En cours', statuts: ['in_progress', 'paused'] },
  { key: 'frozen', label: 'Freeze', statuts: ['frozen'] },
  { key: 'rescheduled', label: 'Replanifié', statuts: ['rescheduled'] },
  { key: 'rejected', label: 'Annulé', statuts: ['rejected'] },
  { key: 'todo', label: 'Planifié', statuts: ['todo'] },
  { key: 'validated', label: 'Validé', statuts: ['validated'] },
  { key: 'done', label: 'Attente validation', statuts: ['done'] },
] as const

export const TASK_STATUTS = Object.keys(TASK_STATUT_META).filter((k) => k !== 'confirmed')

export function getTaskStatutMeta(statut: string): TaskStatutMeta {
  return TASK_STATUT_META[statut] ?? { label: statut, variant: 'neutral', ...STATUS_VARIANT_COLORS.neutral }
}

export function getTaskStatutLabel(statut: string): string {
  return TASK_STATUT_META[statut]?.label ?? statut
}
