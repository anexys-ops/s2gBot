import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { CompactagePv } from '../../api/client'
import { calculerCompactage } from '../../lib/compactageCalc'
import CompactageRapportDocument from './CompactageRapportDocument'

const sig = { fonction: 'Chef Division Laboratoire', nom: 'A. Bri', date_depot: '2001-01-01', qr: null }
const point = (i: number, w: number, ph: number, pd: number, indice: number) => ({
  ordre: i, numero: `P${i}`, point_implantation: 'Couche fondation', implantation: null, nature: 'GNF', mesures: {},
  calcul: { volume_trou: 1000, masse_humide: 2450, masse_seche: 2320, masse_eau: 130, teneur_eau: w, masse_volumique_humide: ph, masse_volumique_seche: pd,
    pourcentage_20mm: 20, masse_volumique_proctor: 2.27, masse_volumique_corrigee: 2.337, indice_compactage: indice },
})
const pv: CompactagePv = {
  id: 1, numero_pv: '0150475', reference_labo: '1237/CC/2026', date_prelevement: '2026-12-28', situation: 'Couche de fondation route 4 pk0+000.00 au pk0+100.30 zone 10',
  client: { id: 1, name: 'ACCIONA' }, chantier: { id: 1, name: 'Station de dessalement de la région Casablanca – Settat' }, entreprise: 'STAIP', technicien: null, centre: { id: 1, code: 'MO' },
  proctor: { id: 2, reference: '257/PR/2026', sigle: 'OPM', norme: 'en_13286_2', masse_volumique: 2.27, teneur_eau: 6.1 },
  nombre_points: 4, complet: true, statut: 'ZZ', statut_label: 'Imprimé', signe: true, cloture: true,
  code_client: 'TI2023', date_emission: '2026-12-30', notes: null, compactage_commentaire_id: 1, commentaire_code: 'CC1', points_commentaire: [],
  commentaire: 'Les résultats des essais effectués sur les échantillons prélevés s’avèrent concluants.', commentaire_manuel: false,
  points: [point(1, 5.5, 2.45, 2.32, 99.3), point(2, 5.6, 2.44, 2.31, 98.4), point(3, 5.7, 2.43, 2.3, 98.1), point(4, 5.3, 2.44, 2.32, 99.2)],
  droits: { modifier: false, imprimer: true, traiter: true, transitions: [] },
  signataires: { page1: { ...sig, fonction: 'Responsable Activité Contrôle & Pilotage Technique', nom: 'F. Hajjami' }, page2: sig },
  historique: [],
}

describe('essai de compactage', () => {
  it('formules du cahier des charges, comme le serveur', () => {
    const c = calculerCompactage({ volume_initial: 100, volume_final: 1100, masse_tare: 200, masse_humide_tare: 2650, masse_seche_tare: '2520', masse_20mm: 464 }, 2.27)
    expect(c).toMatchObject({ volume_trou: 1000, masse_humide: 2450, masse_seche: 2320, masse_eau: 130, teneur_eau: 5.6, masse_volumique_humide: 2.45,
      masse_volumique_seche: 2.32, pourcentage_20mm: 20, masse_volumique_corrigee: 2.337, indice_compactage: 99.27 })
    expect(calculerCompactage({ volume_final: 1100 }, null).indice_compactage).toBeNull()
  })

  it('rapport : garde avec le Proctor de référence, tableau des points, commentaire, signatures au statut final', () => {
    const html = renderToStaticMarkup(<CompactageRapportDocument pv={pv} qr={null} />).replace(/<!-- -->/g, '')
    expect(html).toContain('Contrôle de compactage')
    expect(html).toContain('Norme NF P 94-061-2 (1996)')
    expect(html).toContain('ρdOPM = 2,27 Mg/m³ — WOPM = 6,1 %')
    expect(html).toContain('EN ISO 13286-2')
    expect(html).toContain('Indice de<br/>compactage (%)')
    expect(html).toContain('s’avèrent concluants')
    expect(html).toContain('A. Bri — signature déposée le 01/01/2001')
    expect(html.match(/class="bdoc-page"/g)?.length).toBe(2)
    const dossier = process.env.BETON_APERCU
    if (dossier) {
      mkdirSync(dossier, { recursive: true })
      writeFileSync(`${dossier}/compactage.html`, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="doc.css"><body style="margin:0;background:#eee">${html}`)
    }
    // Avant un statut qui autorise l'impression : pas de signature.
    const projet = renderToStaticMarkup(<CompactageRapportDocument pv={{ ...pv, signe: false, statut: '01', statut_label: 'Validation responsable laboratoire' }} qr={null} />)
    expect(projet).toContain('Projet — en cours de validation')
    expect(projet).not.toContain('A. Bri')
  })
})
