import type { BetonTypeEssai } from '../api/client'

const PI = 3.1416

export type BetonCalcResult = {
  moyen_diametre: number | null
  moyen_hauteur: number | null
  masse_volumique: number | null
  resistance: number | null
}

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * Aperçu immédiat des résultats pendant la saisie. Mêmes formules que le serveur
 * (BetonCalculService), qui reste la référence à l'enregistrement.
 */
export function calculerBeton(type: BetonTypeEssai, m: Partial<Record<string, number | null>>): BetonCalcResult {
  const v = (k: string) => Number(m[k] ?? 0) || 0
  const out: BetonCalcResult = { moyen_diametre: null, moyen_hauteur: null, masse_volumique: null, resistance: null }

  if (type === 'fendage') {
    if (v('charge') && v('d1') && v('h1')) {
      out.resistance = r2(Math.round((2 * v('charge')) / (PI * v('d1') * v('h1')) / 0.05) * 0.05)
    }
    return out
  }
  if (type === 'flexion') {
    if (v('charge') && v('d1') && v('d2')) out.resistance = r2((v('charge') * v('h1')) / (v('d1') * v('d2') * v('d2')))
    return out
  }

  const moyD = v('d2') ? (v('d1') + v('d2') + v('d3') + v('d4') + v('d5') + v('d6')) / 6 : v('d1')
  const moyH = v('h2') ? (v('h1') + v('h2') + v('h3')) / 3 : v('h1')
  out.moyen_diametre = moyD ? r2(moyD) : null
  out.moyen_hauteur = moyH ? r2(moyH) : null
  if (moyD && moyH && v('masse')) {
    out.masse_volumique = Math.round(((v('masse') / (PI * ((moyD * moyD) / 4) * moyH)) * 1e9) / 10) * 10
  }
  if (moyD && v('charge')) out.resistance = r2((v('charge') / (PI * ((moyD * moyD) / 4))) * 1000)
  return out
}

/** Date d'essai = date de prélèvement + âge (jours ou heures). */
export function dateEssaiBeton(datePrelevement: string, age: number, unite: 'J' | 'H'): string {
  if (!datePrelevement) return ''
  const d = new Date(`${datePrelevement}T00:00:00`)
  if (Number.isNaN(d.getTime())) return ''
  if (unite === 'H') d.setHours(d.getHours() + age)
  else d.setDate(d.getDate() + age)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
