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
  // Hauteur moyenne : (h1 + h2 + h3) / 3 si h2 et h3 sont renseignées, sinon h1 seule.
  const moyH = v('h2') && v('h3') ? (v('h1') + v('h2') + v('h3')) / 3 : v('h1')
  out.moyen_diametre = moyD ? r2(moyD) : null
  out.moyen_hauteur = moyH ? r2(moyH) : null
  if (moyD && moyH && v('masse')) {
    out.masse_volumique = Math.round(((v('masse') / (PI * ((moyD * moyD) / 4) * moyH)) * 1e9) / 10) * 10
  }
  if (moyD && v('charge')) out.resistance = r2((v('charge') / (PI * ((moyD * moyD) / 4))) * 1000)
  return out
}

/**
 * Date d'essai = date de prélèvement + âge (jours et heures). Dès que l'âge compte des heures,
 * on part de l'heure de coulage — même règle que le serveur.
 */
export function dateEssaiBeton(datePrelevement: string, age: number, unite: 'J' | 'H', heures = 0, heureCoulage = ''): string {
  if (!datePrelevement) return ''
  const avecHeures = unite === 'H' || heures > 0
  const d = new Date(`${datePrelevement}T${avecHeures && /^\d{2}:\d{2}/.test(heureCoulage) ? heureCoulage.slice(0, 5) : '00:00'}:00`)
  if (Number.isNaN(d.getTime())) return ''
  if (unite === 'H') d.setHours(d.getHours() + age)
  else { d.setDate(d.getDate() + age); d.setHours(d.getHours() + heures) }
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** « JJ HH MM SS » → secondes, ou null si la durée n'est pas saisie sous cette forme. */
export function dureeBetonSecondes(duree: string | null | undefined): number | null {
  const m = /^\s*(\d{1,3})\D+(\d{1,2})\D+(\d{1,2})\D+(\d{1,2})\s*$/.exec(duree ?? '')
  return m ? Number(m[1]) * 86400 + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]) : null
}

/** « 01 12 00 00 » → « 1 j 12 h 00 min 00 s » pour l'impression ; une saisie libre est rendue telle quelle. */
export function dureeBetonLisible(duree: string | null | undefined): string {
  const m = /^\s*(\d{1,3})\D+(\d{1,2})\D+(\d{1,2})\D+(\d{1,2})\s*$/.exec(duree ?? '')
  return m ? `${Number(m[1])} j ${m[2].padStart(2, '0')} h ${m[3].padStart(2, '0')} min ${m[4].padStart(2, '0')} s` : (duree ?? '')
}

/** Date de réception proposée : prélèvement (+ heure de coulage) + durée de conservation avant démoulage. */
export function receptionBetonProposee(datePrelevement: string, heureCoulage: string, dureeAvant: string): string {
  if (!datePrelevement) return ''
  const d = new Date(`${datePrelevement}T${/^\d{2}:\d{2}/.test(heureCoulage) ? heureCoulage.slice(0, 5) : '00:00'}:00`)
  if (Number.isNaN(d.getTime())) return ''
  d.setSeconds(d.getSeconds() + (dureeBetonSecondes(dureeAvant) ?? 0))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
