import type { CompactageCalcul } from '../api/client'

/**
 * Essai de compactage — aperçu immédiat pendant la saisie. Mêmes formules que le serveur (CompactageService).
 * Volumes en cm³, masses en g : masses volumiques en g/cm³, teneur en eau et indice en %.
 */
export function calculerCompactage(m: Record<string, number | string | null | undefined>, mvProctor: number | null): CompactageCalcul {
  const v = (k: string) => Number(String(m[k] ?? '').replace(',', '.')) || 0
  const r = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d
  const o: CompactageCalcul = { volume_trou: null, masse_humide: null, masse_seche: null, masse_eau: null, teneur_eau: null, masse_volumique_humide: null,
    masse_volumique_seche: null, pourcentage_20mm: null, masse_volumique_proctor: null, masse_volumique_corrigee: null, indice_compactage: null }
  if (v('volume_final')) o.volume_trou = r(v('volume_final') - v('volume_initial'), 2)
  if (v('masse_humide_tare')) o.masse_humide = v('masse_humide_tare') - v('masse_tare')
  if (v('masse_seche_tare')) o.masse_seche = r(v('masse_seche_tare') - v('masse_tare'), 2)
  if (o.masse_humide !== null && o.masse_seche !== null) o.masse_eau = r(o.masse_humide - o.masse_seche, 2)
  if (o.masse_eau !== null && o.masse_seche) o.teneur_eau = (o.masse_eau / o.masse_seche) * 100
  if (o.masse_humide !== null && o.volume_trou) o.masse_volumique_humide = o.masse_humide / o.volume_trou
  if (o.masse_volumique_humide !== null && o.teneur_eau !== null) o.masse_volumique_seche = o.masse_volumique_humide / (1 + o.teneur_eau / 100)
  if (o.masse_seche) o.pourcentage_20mm = (v('masse_20mm') / o.masse_seche) * 100
  if (mvProctor) {
    o.masse_volumique_proctor = mvProctor
    if (o.pourcentage_20mm !== null) o.masse_volumique_corrigee = mvProctor / (1 + (o.pourcentage_20mm / 100) * (mvProctor / 2.65 - 1))
  }
  if (o.masse_volumique_seche !== null && o.masse_volumique_corrigee) o.indice_compactage = (o.masse_volumique_seche / o.masse_volumique_corrigee) * 100
  ;(Object.keys(o) as Array<keyof CompactageCalcul>).forEach((k) => {
    const val = o[k]
    if (val !== null) o[k] = r(val, ['masse_volumique_humide', 'masse_volumique_seche', 'masse_volumique_proctor', 'masse_volumique_corrigee'].includes(k) ? 3 : 2)
  })
  return o
}

export const COMPACTAGE_MESURES: Array<{ cle: string; label: string; unite: string }> = [
  { cle: 'volume_initial', label: 'Volume initial V0', unite: 'cm³' },
  { cle: 'volume_final', label: 'Volume final Vt', unite: 'cm³' },
  { cle: 'masse_tare', label: 'Masse tare', unite: 'g' },
  { cle: 'masse_humide_tare', label: 'Masse humide + tare', unite: 'g' },
  { cle: 'masse_seche_tare', label: 'Masse sèche + tare', unite: 'g' },
  { cle: 'masse_20mm', label: 'Masse > 20 mm', unite: 'g' },
]
