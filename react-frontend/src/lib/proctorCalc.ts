/**
 * Essai Proctor — aperçu immédiat pendant la saisie. Mêmes formules que le serveur (ProctorCalculService),
 * qui reste la référence à l'enregistrement. Masses en g, volumes en cm³ : masses volumiques en Mg/m³.
 */
export type ProctorNorme = 'nf_p94_093' | 'en_13286_2'
export type ProctorCalcul = {
  masse_sol_humide: number | null
  masse_sol_sec: number | null
  masse_eau: number | null
  masse_volumique_humide: number | null
  masse_volumique_seche: number | null
  teneur_eau: number | null
}

const arrondi = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

export function calculerProctor(norme: ProctorNorme, m: Record<string, number | string | null | undefined>): ProctorCalcul {
  const v = (k: string) => Number(String(m[k] ?? '').replace(',', '.')) || 0
  const o: ProctorCalcul = { masse_sol_humide: null, masse_sol_sec: null, masse_eau: null, masse_volumique_humide: null, masse_volumique_seche: null, teneur_eau: null }

  if (norme === 'en_13286_2') {
    if (v('seconde_pesee') && v('masse_contenant')) o.masse_sol_sec = v('seconde_pesee') - v('masse_contenant')
    if (v('masse_contenant_humide') && o.masse_sol_sec && v('masse_contenant')) o.masse_eau = v('masse_contenant_humide') - (o.masse_sol_sec + v('masse_contenant'))
    if (o.masse_eau && o.masse_sol_sec) o.teneur_eau = (100 * o.masse_eau) / o.masse_sol_sec
    if (v('masse_moule') && v('masse_totale_humide') && v('volume_moule')) {
      o.masse_sol_humide = v('masse_totale_humide') - v('masse_moule')
      o.masse_volumique_humide = o.masse_sol_humide / v('volume_moule')
    }
    if (o.masse_volumique_humide && o.teneur_eau) o.masse_volumique_seche = (100 * o.masse_volumique_humide) / (100 + o.teneur_eau)
  } else {
    if (v('masse_totale_humide') && v('masse_moule')) o.masse_sol_humide = v('masse_totale_humide') - v('masse_moule')
    if (v('masse_tare') && v('masse_seche_tare')) o.masse_sol_sec = v('masse_seche_tare') - v('masse_tare')
    if (v('volume_moule') && o.masse_sol_humide) o.masse_volumique_humide = o.masse_sol_humide / v('volume_moule')
    if (v('volume_moule') && o.masse_sol_sec) o.masse_volumique_seche = o.masse_sol_sec / v('volume_moule')
    if (v('masse_humide_tare') && v('masse_seche_tare')) o.masse_eau = v('masse_humide_tare') - v('masse_seche_tare')
    if (o.masse_eau && o.masse_sol_sec) o.teneur_eau = (o.masse_eau / o.masse_sol_sec) * 100
  }
  ;(Object.keys(o) as Array<keyof ProctorCalcul>).forEach((k) => {
    const val = o[k]
    if (val !== null) o[k] = arrondi(val, k === 'masse_volumique_humide' || k === 'masse_volumique_seche' ? 3 : 2)
  })
  return o
}

/** Masse volumique sèche sur la courbe de saturation Sr (%) : ρd = Sr × ρs / (Sr + w × ρs). */
export const saturationProctor = (w: number, sr: number, ps = 2.65) => arrondi((sr * ps) / (sr + w * ps), 3)

/** Optimum : sommet de la courbe (premier point après lequel ρd redescend), sinon la plus forte valeur. */
export function optimumProctor(points: Array<{ w: number; pd: number }>): { w: number; pd: number } | null {
  const p = [...points].sort((a, b) => a.w - b.w)
  if (p.length === 0) return null
  const r = (n: number) => Math.round(n * 100) / 100
  for (let i = 0; i < p.length - 1; i += 1) {
    if (r(p[i + 1].pd) < r(p[i].pd) && (i === 0 || r(p[i].pd) >= r(p[i - 1].pd))) return p[i]
  }
  return p.reduce((best, x) => (x.pd > best.pd ? x : best), p[0])
}

/** Libellés et unités des pesées saisies, par norme et dans l'ordre de saisie. */
export const PROCTOR_MESURES: Record<ProctorNorme, Array<{ cle: string; label: string; unite: string }>> = {
  nf_p94_093: [
    { cle: 'pourcentage_eau', label: 'Pourcentage d’eau', unite: '%' },
    { cle: 'masse_totale_humide', label: 'Masse totale humide', unite: 'g' },
    { cle: 'masse_moule', label: 'Masse du moule', unite: 'g' },
    { cle: 'volume_moule', label: 'Volume du moule', unite: 'cm³' },
    { cle: 'masse_tare', label: 'Masse de la tare', unite: 'g' },
    { cle: 'masse_humide_tare', label: 'Sol humide + tare', unite: 'g' },
    { cle: 'masse_seche_tare', label: 'Sol sec + tare', unite: 'g' },
  ],
  en_13286_2: [
    { cle: 'masse_eau_ajoutee', label: 'Masse d’eau ajoutée', unite: '%' },
    { cle: 'masse_moule', label: 'Masse du moule (m1)', unite: 'g' },
    { cle: 'volume_moule', label: 'Volume interne du moule (V)', unite: 'cm³' },
    { cle: 'masse_totale_humide', label: 'Masse totale humide', unite: 'g' },
    { cle: 'masse_contenant', label: 'Masse du contenant M′2', unite: 'g' },
    { cle: 'masse_contenant_humide', label: 'Contenant + prise humide M′1+M′2', unite: 'g' },
    { cle: 'masse_contenant_seche', label: 'Contenant + prise sèche M′d1+M′2', unite: 'g' },
    { cle: 'seconde_pesee', label: 'Seconde pesée, prise sèche Mdi+M′2', unite: 'g' },
  ],
}
