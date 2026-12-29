import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mkdirSync, writeFileSync } from 'node:fs'
import { proctorApi, type ProctorOptions, type ProctorPv } from '../../api/client'
import ProctorRapportDocument from './ProctorRapportDocument'
import ProctorPvPage from './ProctorPvPage'

const sig = { fonction: 'Chef Division Laboratoire', nom: 'A. Bri', date_depot: '2001-01-01', qr: null }
const ech = (i: number, pd: number, w: number) => ({
  ordre: i, numero: `P${i}`, mesures: {}, sr100: null, sr80: null,
  calcul: { masse_sol_humide: null, masse_sol_sec: null, masse_eau: null, masse_volumique_humide: null, masse_volumique_seche: pd, teneur_eau: w },
})
const pv: ProctorPv = {
  id: 1, reference_labo: '0296/PR/2026', reference_rapport: '25/63-ES-2026', norme: 'nf_p94_093', norme_label: 'NF P 94-093 (2014)', type_proctor: 'modifie',
  type_proctor_label: 'Proctor modifié', sigle: 'OPM', client: { id: 1, name: 'DIRECTION PROVINCIALE D’OUEZZANE' }, chantier: { id: 1, name: 'Élargissement et renforcement de la RR408' },
  dossier_id: null, centre: { id: 1, code: 'MO' }, technicien: null, date_prelevement: '2026-12-20', lieu_prelevement: 's22+pk10+500', date_essai: '2026-12-22',
  nature_materiau: 'argile', nombre_echantillons: 5, masse_volumique_seche_max: 1.45, teneur_eau_optimale: 22.4,
  code_client: 'TI1829', date_reception: '2026-12-21', date_emission: '2026-12-23', profondeur: null, couleur: 'brunâtre', etat_reception: 'R.A.S', preleve_par: 's2g', preleve_par_autre: null,
  designation_materiau: null, provenance: 'Emprunt PK 12', destination: 'les travaux de remblaiement', refus: { 5: '0', 20: '0' }, ps: 2.65, dmax: null, type_ps: null, dame: null, moule: null,
  courbe_type: 2, masse_volumique_corrigee: null, teneur_eau_corrigee: null, commentaire: 'L’essai Proctor réalisé sur l’échantillon testé a révélé une masse volumique sèche ρd(OPM) de (1.45± 0,0412) Mg/m³ avec une teneur en eau W(OPM) de (22.4± 0,342) (%).',
  commentaire_manuel: false, notes: null,
  echantillons: [ech(1, 1.3, 18.2), ech(2, 1.41, 20.3), ech(3, 1.45, 22.4), ech(4, 1.37, 24.2), ech(5, 1.27, 26.4)],
  signataires: { page1: { ...sig, fonction: 'Responsable Activité Contrôle & Pilotage Technique', nom: 'F. Hajjami' }, page2: sig },
}

describe('essai Proctor : rapport et fiche', () => {
  it('rapport : garde, identification, courbe avec saturation, commentaire', () => {
    const html = renderToStaticMarkup(<ProctorRapportDocument pv={pv} qr={null} />)
    expect(html).toContain('RAPPORT D’ESSAIS')
    expect(html).toContain('NORME NM NF P94-093 (2014)')
    expect(html).toContain('Pourcentage de refus à 20 mm')
    expect(html.replace(/<!-- -->/g, '')).toContain('ρdOPM = 1,45 Mg/m³')
    expect(html.replace(/<!-- -->/g, '')).toContain('WOPM = 22,4 %')
    expect(html).toContain('Sr = 100 %')
    expect(html).toContain('☑ S2G')
    expect(html.match(/class="bdoc-page"/g)?.length).toBe(2)
    const dossier = process.env.BETON_APERCU
    if (dossier) {
      mkdirSync(dossier, { recursive: true })
      writeFileSync(`${dossier}/proctor.html`, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="doc.css"><body style="margin:0;background:#eee">${html}`)
    }
    // Norme EN, courbe de type 1 : ses tamis de refus, pas de courbes de saturation.
    const en = renderToStaticMarkup(<ProctorRapportDocument pv={{ ...pv, norme: 'en_13286_2', courbe_type: 1, refus: { 16: '48', '31.5': '20', 63: '0' } }} qr={null} />)
    expect(en).toContain('NORME EN 13286-2 (2010)')
    expect(en).toContain('Pourcentage de refus à 31,5 mm = 20 %')
    expect(en).not.toContain('Sr = 100 %')
  })

  it('fiche : le nombre d’échantillons génère les lignes, les calculs se font pendant la saisie', async () => {
    const options = { normes: [{ value: 'nf_p94_093', label: 'NF P 94-093 (2014)' }, { value: 'en_13286_2', label: 'EN 13286-2 (2010)' }],
      types: [{ value: 'normal', label: 'Proctor normal' }, { value: 'modifie', label: 'Proctor modifié' }], preleve_par: [{ value: 's2g', label: 'S2G' }],
      refus: { nf_p94_093: ['5', '20'], en_13286_2: ['16', '31.5', '63'] }, lettres: ['A', 'B', 'C'], types_ps: [], techniciens: [], centres: [] } as ProctorOptions
    vi.spyOn(proctorApi, 'options').mockResolvedValue(options)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/proctor/nouveau']}><Routes><Route path="/proctor/nouveau" element={<ProctorPvPage />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('Refus à 20 mm (%)')
    // Signalétique : champs obligatoires signalés, provenance « N.C » par défaut, plus de champ « Matériau destiné pour ».
    expect(screen.getByRole('alert').textContent).toContain('client, chantier, centre, technicien, lieu de prélèvement, date de réception')
    expect((screen.getByLabelText('Provenance') as HTMLInputElement).value).toBe('N.C')
    expect(screen.queryByLabelText('Matériau destiné pour')).toBeNull()
    expect((screen.getByRole('button', { name: 'Créer l’essai' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: 'Données Proctor' }))
    expect(screen.getAllByLabelText(/^Masse du moule — P/)).toHaveLength(5)
    expect(screen.getByText('DÉTERMINATION DE LA TENEUR EN EAU')).toBeTruthy()
    expect(screen.getByLabelText('Masse volumique corrigée (Mg/m³)')).toBeTruthy()
    expect(screen.getByLabelText('Teneur en eau corrigée (%)')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Nombre d’échantillons'), { target: { value: '6' } })
    expect(screen.getAllByLabelText(/^Masse du moule — P/)).toHaveLength(6)
    const saisir = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } })
    saisir('Masse totale humide — P1', '5600'); saisir('Masse du moule — P1', '3800'); saisir('Volume du moule — P1', '944')
    saisir('Masse de la tare — P1', '200'); saisir('Masse du sol humide + tare — P1', '2000'); saisir('Masse du sol sec + tare — P1', '1700')
    expect(screen.getAllByText('1,59')).toHaveLength(2)   // ρd sèche calculée en direct, et ρd à Sr = 80 % pour w = 20 %
    expect(screen.getByText('1,73')).toBeTruthy()         // ρd à Sr = 100 %
    expect(screen.getByText('20,0')).toBeTruthy()      // teneur en eau
    // Réduire le nombre de lignes : sans question si les lignes retirées sont vides…
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.change(screen.getByLabelText('Nombre d’échantillons'), { target: { value: '3' } })
    expect(confirm).not.toHaveBeenCalled()
    expect(screen.getAllByLabelText(/^Masse du moule — P/)).toHaveLength(3)
    // … mais une confirmation est demandée si elles contiennent des pesées ; refusée, rien n'est supprimé.
    saisir('Masse du moule — P3', '3800')
    fireEvent.change(screen.getByLabelText('Nombre d’échantillons'), { target: { value: '2' } })
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('P3'))
    expect(screen.getAllByLabelText(/^Masse du moule — P/)).toHaveLength(3)
    // Norme EN : les colonnes de pesée changent.
    fireEvent.click(screen.getByRole('tab', { name: 'Signalétique' }))
    fireEvent.change(screen.getByLabelText('Norme *'), { target: { value: 'en_13286_2' } })
    expect(screen.getByText('Refus à 31,5 mm (%)')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Données Proctor' }))
    expect(screen.getAllByLabelText(/^Seconde pesée, prise sèche/)).toHaveLength(3)
  })
})
