import { describe, expect, it, vi } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { BetonEcrasementRow, BetonTypeEssai } from '../../api/client'
import { imprimerListeEcrasement } from './betonEcrasementPrint'

const ligne = (i: number) => ({
  id: i, ordre: i, numero: `0703453/${i}`, numero_pv: '0703453', age_valeur: 7, age_unite: 'J', age_label: '7 J', date_essai: '2026-12-17', statut: 'saisi',
  classe_beton: 'B30', classe_beton_rapport: 'B30 Hydrof', dimension_nominale: '160*320',
  valeurs: { d1: '159.8', d2: '159.9', h1: '319.8', masse: '15.18', charge: '600' }, resistance_calculee: '29,84', rupture: 'Correcte', surface: 'Plane', humidite: 'Humide',
}) as unknown as BetonEcrasementRow & { valeurs: Record<string, string>; resistance_calculee: string; rupture: string; surface: string; humidite: string }

function rendre(type: BetonTypeEssai, vide: boolean): string {
  let html = ''
  vi.stubGlobal('open', () => ({ document: { write: (h: string) => { html = h }, close: () => undefined } }))
  imprimerListeEcrasement(type, Array.from({ length: 22 }, (_, i) => ligne(i + 1)), { du: '2026-12-17', au: '2026-12-17' }, vide)
  vi.unstubAllGlobals()
  const dossier = process.env.BETON_APERCU
  if (dossier) {
    mkdirSync(dossier, { recursive: true })
    writeFileSync(`${dossier}/ecrasement-${type}.html`, html.replace(/<script>.*<\/script>/s, '').replace(/src="[^"]*\/s2g-logo.png"/, 'src="s2g-logo.png"'))
  }
  return html
}

describe('impression de la liste d’écrasement au modèle du laboratoire', () => {
  it('compression : fiche EN T-01-02', () => {
    const html = rendre('compression', true)
    expect(html).toContain('LISTE D&#39;ECRASEMENT DES EPROUVETTES DE BETON'.replace('&#39;', "'"))
    expect(html).toContain('EN T-01-02')
    expect(html).toContain('01/PR-014-06')
    expect(html).toContain('B30 Hydrof')
    expect(html).not.toContain('159.8')          // liste vide : les mesures restent à remplir à la main
    expect(rendre('compression', false)).toContain('159.8')
    expect(rendre('convenance', true)).toContain('Essai de convenance')
  })
  it('fendage et flexion : fiches EN T-64-01 et EN T-63-01', () => {
    expect(rendre('fendage', false)).toContain('EN T-64-01')
    const flexion = rendre('flexion', false)
    expect(flexion).toContain('EN T-63-01')
    expect(flexion).toContain('Charge en deux points')
    expect(flexion).toContain('Humide')
  })
})
