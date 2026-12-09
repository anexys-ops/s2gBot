import type { TaskTestFormSummary } from '../api/client'

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

/** Champ « Nombre d'échantillons » (clé ou libellé, accents et pluriel tolérés). */
export function isSampleCountField(field: { key?: string | null; label?: string | null }): boolean {
  return [field.key, field.label].some((raw) => {
    if (!raw) return false
    const n = normalize(raw)
    return /^(nombre|nb|nbre)_(d_)?(de_)?echantillons?$/.test(n)
  })
}

/**
 * Nombre d'échantillons saisi par le technicien dans un formulaire d'essai de la tâche,
 * utilisé pour préremplir le « Nombre d'étiquettes » (une étiquette par échantillon).
 * Premier formulaire renseigné qui porte ce champ ; null si aucun.
 */
export function sampleCountFromTaskForms(
  forms: TaskTestFormSummary[] | undefined,
): { count: number; formName: string } | null {
  for (const form of forms ?? []) {
    const answers = form.submission?.answers
    if (!answers) continue
    const fields = form.form_fields ?? []
    const keys = [
      ...fields.filter((f) => isSampleCountField(f)).map((f) => f.key),
      ...Object.keys(answers).filter((k) => isSampleCountField({ key: k })),
    ]
    for (const key of keys) {
      const value = Number(String(answers[key] ?? '').replace(',', '.'))
      if (Number.isFinite(value) && value >= 1) {
        return { count: Math.floor(value), formName: form.test_type.name }
      }
    }
  }
  return null
}

/**
 * Natures du tableau « Nature d'échantillons » d'un formulaire d'essai (lignes {numero, nature}),
 * dans l'ordre des numéros — miroir de FormSampleCount::naturesFromAnswers côté API.
 */
export function naturesFromAnswers(answers: Record<string, unknown> | null | undefined): string[] {
  for (const [key, value] of Object.entries(answers ?? {})) {
    if (!Array.isArray(value) || !normalize(key).includes('nature')) continue
    const rows = value.flatMap((row, index) => {
      if (typeof row === 'string') return [{ n: index + 1, nature: row.trim() }]
      if (!row || typeof row !== 'object') return []
      let nature = ''
      let n = index + 1
      for (const [col, cell] of Object.entries(row as Record<string, unknown>)) {
        const c = normalize(col)
        if (c.includes('nature')) nature = String(cell ?? '').trim()
        else if (c.includes('num') && Number.isFinite(Number(cell))) n = Number(cell)
      }
      return [{ n, nature }]
    })
    if (rows.length) return rows.sort((a, b) => a.n - b.n).map((r) => r.nature)
  }
  return []
}

/** Échantillons prévus par les formulaires de la tâche : une nature par échantillon (éventuellement vide). */
export function sampleNaturesFromTaskForms(forms: TaskTestFormSummary[] | undefined): string[] {
  for (const form of forms ?? []) {
    const answers = form.submission?.answers as Record<string, unknown> | undefined
    if (!answers) continue
    const natures = naturesFromAnswers(answers)
    const count = sampleCountFromTaskForms([form])?.count ?? natures.length
    if (count < 1) continue
    return Array.from({ length: count }, (_, i) => natures[i] ?? '')
  }
  return []
}
