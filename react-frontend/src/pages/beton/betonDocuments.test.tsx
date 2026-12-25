import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { mkdirSync, writeFileSync } from 'node:fs'
import QRCode from 'qrcode'
import type { BetonRapport, BetonRecap } from '../../api/client'
import BetonRapportDocument from './BetonRapportDocument'
import { RecapDocument } from './BetonRecapPage'
import { FILTRES_VIDES } from './BetonFiltres'

const rapport: BetonRapport = {
  id: 1, reference: 'PV N° 0703480 (28 J)', numero_pv: '0703480', age_valeur: 28, age_unite: 'J', age_label: '28 J',
  type_essai: 'compression', type_essai_label: 'Compression', client: 'SOCIETE TETOUANE CITY',
  chantier: 'Construction d’un groupement d’habitations « Dyar Sidi Othmane » en RDC+4 étages à Casablanca', entreprise: 'SOLAFAK',
  classe_beton: 'B25', lieu: 'PH 2éme étage — immeuble 1 GH4 tranche 7', date_prelevement: '2026-12-04', resistance_moyenne: 26.9,
  texte: 'La résistance à la compression à 28jour obtenue sur les échantillons prélevées est de (26.9± 0.07) MPA, valeur conforme aux exigences spécifiées dans la norme marocaine NM 10.1.0.08 pour un béton de classe nominale B25',
  texte_manuel: false, date_emission: '2027-01-02', emis: true, antidate: false, statut: '30', statut_label: 'À imprimer', signe: true, annexe: true,
  droits: { resultats: false, commentaire: false, pv: false, imprimer: true, traiter: true, transitions: [{ code: '20', libelle: 'Validation directeur technique' }] }, historique: [],
  signataires: {
    page1: { fonction: 'Responsable Contrôle Technique', nom: 'F. Hajjami', date_depot: '2015-01-01', qr: 'Fonction : Responsable Contrôle Technique\nNom : F. Hajjami\nDate de dépôt : 01/01/2015' },
    page2: { fonction: 'Chef Division Laboratoire', nom: 'A. Bri', date_depot: '2001-01-01', qr: 'Fonction : Chef Division Laboratoire\nNom : A. Bri\nDate de dépôt : 01/01/2001' },
  },
  pv: {
    id: 1, code_client: 'TI1862', type_prelevement: null, dimension_nominale: '160*320', date_reception: '2026-12-07', heure_coulage: '15:30',
    temperature_beton: null, temperature_ambiante: 20, affaissement: 110, technicien: 'A. BRI', nombre_eprouvettes: 6,
    classe_beton: 'B25', nature_controle: 'Prélèvement', type_beton: 'Livré', affaissement_type: 'reel', affaissements: [], composition: null, imputations: [],
    infos: { fournisseur: 'SPAB', numero_bl: '67005', type_echantillon: 'Ponctuelle', methode_serrage: 'Tige de piquage', confectionne_par: 'S2G', conservation_avant_demoulage: 'Sable humide', conservation_apres_demoulage: 'Sable humide', duree_avant_demoulage: '03 00 00 00', duree_apres_demoulage: '', plage_temperature: '14/18 °C', mode_conservation_labo: 'Humidité >= 95% et T°=20°± 2°C', preparation_faces: 'A la rectifieuse', temperature_essai: '21 °C' },
  },
  norme: { essai: 'NM EN 12390-3 (2021)', libelle: 'Résistance à la compression', arrondi: '0.1' },
  seuil: 25,
  eprouvettes: [
    { id: 1, age_valeur: 7, age_unite: 'J' as const, age_label: '7 J', serie: '7 J', courant: false, moyenne: 18.9, verrouille: true, etat_surface: 'Plane', d3: null, d4: null, d5: null, d6: null, h2: null, h3: null,  numero: '0703480/1', date_essai: '2026-12-11', masse: 15.2, d1: 160, d2: 160, h1: 320, diametre: 160, hauteur: 320, masse_volumique: 2360, charge: 370, type_rupture: 'Correcte', etat_humidite: null, resistance: 18.4 },
    { id: 2, age_valeur: 7, age_unite: 'J' as const, age_label: '7 J', serie: '7 J', courant: false, moyenne: 18.9, verrouille: true, etat_surface: 'Plane', d3: null, d4: null, d5: null, d6: null, h2: null, h3: null,  numero: '0703480/2', date_essai: '2026-12-11', masse: 15.2, d1: 160, d2: 160, h1: 320, diametre: 160, hauteur: 320, masse_volumique: 2360, charge: 395, type_rupture: 'Correcte', etat_humidite: null, resistance: 19.65 },
    { id: 3, age_valeur: 7, age_unite: 'J' as const, age_label: '7 J', serie: '7 J', courant: false, moyenne: 18.9, verrouille: true, etat_surface: 'Plane', d3: null, d4: null, d5: null, d6: null, h2: null, h3: null,  numero: '0703480/3', date_essai: '2026-12-11', masse: 15.2, d1: 160, d2: 160, h1: 320, diametre: 160, hauteur: 320, masse_volumique: 2360, charge: 376, type_rupture: 'Correcte', etat_humidite: null, resistance: 18.7 },
    { id: 4, age_valeur: 28, age_unite: 'J' as const, age_label: '28 J', serie: '28 J', courant: true, moyenne: 26.9, verrouille: true, etat_surface: 'Plane', d3: null, d4: null, d5: null, d6: null, h2: null, h3: null, numero: '0703480/4', date_essai: '2027-01-01', masse: 15.18, d1: 159.8, d2: 159.8, h1: 319.8, diametre: 159.8, hauteur: 319.8, masse_volumique: 2370, charge: 600, type_rupture: 'Correcte', etat_humidite: null, resistance: 29.84 },
    { id: 5, age_valeur: 28, age_unite: 'J' as const, age_label: '28 J', serie: '28 J', courant: true, moyenne: 26.9, verrouille: true, etat_surface: 'Plane', d3: null, d4: null, d5: null, d6: null, h2: null, h3: null, numero: '0703480/5', date_essai: '2027-01-01', masse: 15.17, d1: 159.9, d2: 159.9, h1: 319.9, diametre: 159.9, hauteur: 319.9, masse_volumique: 2360, charge: 560, type_rupture: 'Correcte', etat_humidite: null, resistance: 27.85 },
    { id: 6, age_valeur: 28, age_unite: 'J' as const, age_label: '28 J', serie: '28 J', courant: true, moyenne: 26.9, verrouille: true, etat_surface: 'Plane', d3: null, d4: null, d5: null, d6: null, h2: null, h3: null, numero: '0703480/6', date_essai: '2027-01-01', masse: 15.13, d1: 160, d2: 160, h1: 320, diametre: 160, hauteur: 320, masse_volumique: 2350, charge: 460, type_rupture: 'Correcte', etat_humidite: null, resistance: 22.88 },
  ],
  statistiques: { n: 3, min: 22.88, max: 29.84, moyenne: 26.86, ecart_type: 3.58, cv: 13.3, etendue: 6.96, ratio_classe: 107.4 },
  masse_volumique_moyenne: 2360,
  evolution: [
    { age_valeur: 7, age_unite: 'J', age_label: '7 j', jours: 7, valeurs: [18.3, 19.7, 18.7], moyenne: 18.9 },
    { age_valeur: 28, age_unite: 'J', age_label: '28 j', jours: 28, valeurs: [29.84, 27.85, 22.88], moyenne: 26.9 },
  ],
}

const lignes = Array.from({ length: 14 }, (_, i) => {
  const m7 = 19 + ((i * 7) % 9) * 0.8
  const m28 = i === 12 ? null : 24 + ((i * 5) % 11) * 1.1
  return {
    id: i + 1, numero_pv: String(700495 + i).padStart(7, '0'), date_prelevement: `2026-11-${String(11 + i).padStart(2, '0')}`,
    type_essai: 'compression' as const, type_essai_label: 'Compression', type_prelevement: null, client: 'ACCIONA', chantier: 'Station de dessalement', entreprise: 'ACCIONA',
    classe_beton: 'B25', seuil: 25, lieu: i % 2 ? 'Dalle Axe(1/4) File(A/B) IPS (PH) niveau +11,49' : 'Poutre B5 Axe(3) File(A/B) IPS(03) (PH2)',
    ages: [
      { age_valeur: 7, age_unite: 'J' as const, age_label: '7', date_essai: null, valeurs: [m7 - 0.4, m7 + 0.5, m7 - 0.1], moyenne: Math.round(m7 * 10) / 10 },
      { age_valeur: 28, age_unite: 'J' as const, age_label: '28', date_essai: null, valeurs: m28 == null ? [null, null, null] : [m28 - 0.6, m28 + 0.8, m28 - 0.2], moyenne: m28 == null ? null : Math.round(m28 * 10) / 10 },
    ],
    moyenne_28: m28 == null ? null : Math.round(m28 * 10) / 10, conforme_28: m28 == null ? null : m28 >= 25,
  }
})
const recap: BetonRecap = {
  data: lignes, max_ages: 2, max_eprouvettes: 3,
  indicateurs: { pvs: 14, eprouvettes: 84, eprouvettes_validees: 81, pvs_28: 13, conformes_28: 11, non_conformes_28: 2, taux_conformite: 84.6,
    statistiques_28: { n: 13, min: 24, max: 35, moyenne: 29.4, ecart_type: 3.4, cv: 11.6, etendue: 11, ratio_classe: null } },
  par_classe: [{ classe: 'B25', pvs: 14, pvs_28: 13, conformes: 11, non_conformes: 2, n: 13, min: 24, max: 35, moyenne: 29.4, ecart_type: 3.4, cv: 11.6, etendue: 11, ratio_classe: 117.6 }],
}

describe('documents béton', () => {
  it('rapport : garde, résultats au modèle du labo, analyse avec courbes', () => {
    const html = renderToStaticMarkup(<BetonRapportDocument r={rapport} qr={null} />)
    expect(html).toContain('RAPPORT D’ESSAIS')
    expect(html).toContain('PV N° 0703480 (28 J)')
    expect(html).toContain('IV. Résultats')
    expect(html).toContain('26,9')
    expect(html).toContain('✓ Classe atteinte à 28 jours')
    expect(html.match(/<svg/g)?.length).toBe(2)
    expect(html.match(/class="bdoc-page"/g)?.length).toBe(3)
    expect(html).toContain('semac-logo.png')
    expect(html).toContain('3 j 00 h 00 min 00 s')
    expect(html).toContain('18,9')            // rapport cumulatif : la série à 7 j précède celle à 28 j
    expect(html).toContain('F. Hajjami — signature déposée le 01/01/2015')
    expect(html).toContain('Chef Division Laboratoire')
    // Avant le statut 30 : ni signature ni annexe quand elle n'est pas demandée.
    const projet = renderToStaticMarkup(<BetonRapportDocument r={{ ...rapport, statut: '10', signe: false, annexe: false }} qr={null} />)
    expect(projet).toContain('Projet — en cours de validation (statut 10)')
    expect(projet).not.toContain('F. Hajjami')
    expect(projet.match(/class="bdoc-page"/g)?.length).toBe(2)
    sauver('rapport.html', html)
  })

  it('QR code de chaque page : fonction, nom et date de dépôt de la signature du signataire', async () => {
    const codes = await Promise.all([rapport.signataires.page1.qr, rapport.signataires.page2.qr].map((t) => QRCode.toDataURL(t as string, { margin: 0, width: 260 })))
    const html = renderToStaticMarkup(<BetonRapportDocument r={{ ...rapport, annexe: false }} qr={[codes[0], codes[1]]} />)
    expect(html.match(/alt="QR code du signataire/g)?.length).toBe(2)
    expect(html).toContain('QR code du signataire : Chef Division Laboratoire, A. Bri')
    sauver('rapport-signe.html', html)
    // Rapport à 28 j avec trois âges : 9 éprouvettes cumulées.
    const neuf = [...rapport.eprouvettes.slice(0, 3).map((e, i) => ({ ...e, id: 10 + i, numero: `0703480/0${i}`, age_valeur: 3, age_label: '3 J', serie: '3 J', moyenne: 12.4 })), ...rapport.eprouvettes]
    sauver('rapport-9.html', renderToStaticMarkup(<BetonRapportDocument r={{ ...rapport, annexe: false, eprouvettes: neuf }} qr={[codes[0], codes[1]]} />))
  })

  it('convenance : composition et suivi d’affaissement avant les résultats, qui passent en page 3', () => {
    const html = renderToStaticMarkup(<BetonRapportDocument qr={null} r={{
      ...rapport, annexe: false, type_essai: 'convenance', type_essai_label: 'Convenance',
      eprouvettes: rapport.eprouvettes.map((e, i) => (i === 4 ? { ...e, age_label: '28 J 8 H' } : e)),
      signataires: { ...rapport.signataires, page2: { ...rapport.signataires.page2, signature: 'data:image/png;base64,AAAA' } },
      pv: { ...rapport.pv, composition: [{ cle: 'ciment', label: 'Ciment', nature: 'CPJ55', dosage: '310 kg/m³' }, { cle: 'eau', label: 'Eau', nature: '', dosage: '' }],
        affaissements: [{ st: 'ST0', heure: '12 h 50', affaissement: '210' }, { st: 'ST1', heure: '13 h 00', affaissement: '200' }] },
    }} />)
    expect(html).toContain('IV. Composition de béton')
    expect(html).toContain('CPJ55 310 kg/m³')
    expect(html).toContain('V. Suivi des essais d’affaissement')
    expect(html).toContain('VI. Résultats')
    expect(html).toContain('28 J 8 H')                                  // âge en jours et heures, dans la série « 28 J »
    expect(html).toContain('alt="Signature de A. Bri"')
    expect(html.match(/class="bdoc-page"/g)?.length).toBe(3)
    expect(html).toContain('page 3/3')
    sauver('rapport-convenance.html', html)
    // Béton composé hors convenance : composition seule, résultats numérotés V.
    const compose = renderToStaticMarkup(<BetonRapportDocument qr={null} r={{ ...rapport, annexe: false, pv: { ...rapport.pv, composition: [{ cle: 'ciment', label: 'Ciment', nature: 'CPJ45', dosage: '1 sac' }] } }} />)
    expect(compose).toContain('V. Résultats')
    expect(compose).not.toContain('Suivi des essais d’affaissement')
  })

  it('rapport de fendage : colonnes et arrondi propres au type', () => {
    const html = renderToStaticMarkup(<BetonRapportDocument qr={null} r={{ ...rapport, type_essai: 'fendage', type_essai_label: 'Traction par fendage', resistance_moyenne: 4.45, seuil: null,
      norme: { essai: 'NM EN 12390-6 (2021)', libelle: 'Résistance à la traction par fendage', arrondi: '0.05' } }} />)
    expect(html).toContain('fct Moy')
    expect(html).toContain('4,45')
    expect(html).toContain('0,05 MPa')
    expect(html).not.toContain('Masse volumique<br/>(kg/m³)')
  })

  it('récapitulatif : tableau EP1…EP3 par série, indicateurs, courbes', () => {
    const html = renderToStaticMarkup(<RecapDocument recap={recap} filtres={{ ...FILTRES_VIDES, clientNom: 'ACCIONA' }} />)
    expect(html).toContain('EP3')
    expect(html).toContain('Synthèse par classe de béton')
    expect(html.match(/<svg/g)?.length).toBe(2)
    expect(html).toContain('✕')
    sauver('recap.html', html)
  })
})

/** Aperçu facultatif (BETON_APERCU=dossier) pour contrôler la mise en page hors de l'application. */
function sauver(nom: string, html: string) {
  const dossier = process.env.BETON_APERCU
  if (!dossier) return
  mkdirSync(dossier, { recursive: true })
  writeFileSync(`${dossier}/${nom}`, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="doc.css"><body style="margin:0;background:#eee">${html}`)
}
