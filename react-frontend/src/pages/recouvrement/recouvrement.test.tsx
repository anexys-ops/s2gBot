import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ReglementsClientsPage from './ReglementsClientsPage'
import FacturesSuiviPage from './FacturesSuiviPage'

const encaisser = vi.fn().mockResolvedValue({ id: 1 })
const options = { suivi: [{ value: 'initiee', label: 'Initiée' }, { value: 'envoyee', label: 'Envoyée' }], reglement: [{ value: 'partiel', label: 'Réglé partiel' }],
  modes: [{ value: 'cheque', label: 'Chèque' }], banques: ['BMCE'], ribs: [], agents: [{ id: 7, name: 'Salma' }], responsable: true }
const facture = { id: 3, numero: 'FC0987', date: '2026-12-01', client: { id: 1, name: 'ACCIONA' }, chantier: 'Station', dossiers: 'D1', bons_commande: 'BC1', attachements: null,
  montant_ht: 25000, tva: 5000, montant_ttc: 30000, adresse_facturation: null, rib: null, modalites_paiement: null, transmis_par: null, suivi: 'envoyee', suivi_label: 'Envoyée',
  date_envoi: '2026-12-10', date_accuse: null, agent_suivi_id: null, charge_recouvrement_id: 7, montant_regle: 20000, reste: 10000, reglement: 'partiel', reglement_label: 'Réglé partiel' }

vi.mock('../../api/client', () => ({
  clientsApi: { options: () => Promise.resolve([{ id: 1, name: 'ACCIONA' }]) },
  recouvrementApi: {
    options: () => Promise.resolve(options),
    encaissements: () => Promise.resolve({ data: [] }),
    aRegler: () => Promise.resolve({ data: [
      { id: 1, numero: 'FC0100', date: '2026-11-01', montant_ttc: 20000, montant_regle: 0, reste: 20000 },
      { id: 2, numero: 'FC0434', date: '2026-11-15', montant_ttc: 10000, montant_regle: 0, reste: 10000 },
      { id: 3, numero: 'FC0987', date: '2026-12-01', montant_ttc: 30000, montant_regle: 0, reste: 30000 },
    ] }),
    encaisser: (p: unknown) => encaisser(p),
    recouvrement: () => Promise.resolve({ data: [facture] }),
    factures: () => Promise.resolve({ data: [facture] }),
    facture: () => Promise.resolve(facture),
    listes: () => Promise.resolve({ data: [] }),
  },
}))
vi.mock('../../components/ds/SearchableSelect', () => ({
  default: ({ options: o, value, onChange }: { options: Array<{ id: string; label: string }>; value: string; onChange: (v: string) => void }) => (
    <select aria-label="Client" value={value} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{o.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
  ),
}))

const monter = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>)

describe('règlements et recouvrement', () => {
  beforeEach(() => encaisser.mockClear())

  it('un chèque de 50 000 réparti sur trois factures, validé seulement quand le total est juste', async () => {
    monter(<ReglementsClientsPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau règlement' }))
    await waitFor(() => expect(screen.getAllByLabelText('Client')[0].querySelectorAll('option').length).toBe(2))
    fireEvent.change(screen.getAllByLabelText('Client')[0], { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Montant du règlement *'), { target: { value: '50000' } })
    const a = await screen.findByLabelText('Montant à régler — FC0100')
    const valider = screen.getByRole('button', { name: 'Valider le règlement' })
    // Dépassement du reste à régler : bloqué.
    fireEvent.change(a, { target: { value: '25000' } })
    expect(screen.getByText(/dépasse le reste à régler : FC0100/)).toBeTruthy()
    expect((valider as HTMLButtonElement).disabled).toBe(true)
    // Répartition proposée : 20 000 / 10 000 / 20 000.
    fireEvent.click(screen.getByRole('button', { name: 'Répartir sur les plus anciennes' }))
    expect((screen.getByLabelText('Montant à régler — FC0987') as HTMLInputElement).value).toBe('20000')
    // Total différent du règlement : bloqué.
    fireEvent.change(screen.getByLabelText('Montant à régler — FC0987'), { target: { value: '15000' } })
    expect(screen.getByText(/Il reste 5.000,00 à affecter/)).toBeTruthy()
    expect((valider as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Montant à régler — FC0987'), { target: { value: '20000' } })
    fireEvent.click(valider)
    await waitFor(() => expect(encaisser).toHaveBeenCalled())
    expect(encaisser.mock.calls[0][0]).toMatchObject({ client_id: 1, mode: 'cheque', montant: 50000,
      affectations: [{ invoice_id: 1, montant: 20000 }, { invoice_id: 2, montant: 10000 }, { invoice_id: 3, montant: 20000 }] })
  })

  it('recouvrement : le responsable voit le chargé, le reste à régler et peut affecter', async () => {
    monter(<FacturesSuiviPage mode="recouvrement" />)
    expect(await screen.findByText('FC0987')).toBeTruthy()
    expect(screen.getAllByText('Réglé partiel').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Salma').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Affecter' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Sélectionner la facture FC0987'))
    expect(screen.getByRole('button', { name: 'Affecter (1)' })).toBeTruthy()
  })
})
