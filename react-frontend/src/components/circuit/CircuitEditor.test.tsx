import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CircuitEditor from './CircuitEditor'
import { circuitsApi, type Circuit } from '../../api/client'

const circuit: Circuit = {
  module: 'beton', libelle: 'Rapports béton', parametre: true, peut_modifier: true,
  groupes: [{ id: 1, name: 'Direction & Responsables' }, { id: 9, name: 'Responsable contrôle technique' }],
  utilisateurs: [{ id: 47, name: 'A. Bri' }],
  statuts: [
    { code: '01', libelle: 'Responsable laboratoire', modification: true, modification_pv: false, impression: false, final: false, groupes_consultation: [], groupes_traitement: [], utilisateurs_traitement: [47], transitions: [{ vers: '30', groupes: [] }] },
    { code: '30', libelle: 'À imprimer', modification: false, modification_pv: false, impression: true, final: true, groupes_consultation: [], groupes_traitement: [9], utilisateurs_traitement: [], transitions: [] },
  ],
}

describe('paramétrage du circuit de validation', () => {
  it('affiche les statuts, permet d’en créer un et enregistre droits, groupes et transitions', async () => {
    vi.spyOn(circuitsApi, 'get').mockResolvedValue(circuit)
    const save = vi.spyOn(circuitsApi, 'save').mockImplementation(async (_m, statuts) => ({ ...circuit, statuts }))
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CircuitEditor module="beton" /></QueryClientProvider>)

    await screen.findByDisplayValue('Responsable laboratoire')
    expect(screen.getByText('Droit de modification : non autorisé')).toBeTruthy()      // statut 30
    expect(screen.getByText('Droit d’impression : autorisé')).toBeTruthy()
    expect(screen.getAllByText('A. Bri').length).toBeGreaterThan(0)                                    // personne désignée au statut 01
    expect(screen.getAllByText('Responsable contrôle technique').length).toBeGreaterThan(0)

    // Nouveau statut : sans code, l'enregistrement est bloqué.
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un statut' }))
    const enregistrer = screen.getByRole('button', { name: 'Enregistrer le circuit' }) as HTMLButtonElement
    expect(enregistrer.disabled).toBe(true)
    const codes = screen.getAllByPlaceholderText('10') as HTMLInputElement[]
    fireEvent.change(codes[2], { target: { value: '15' } })
    fireEvent.change((screen.getAllByPlaceholderText('Validation responsable contrôle') as HTMLInputElement[])[2], { target: { value: 'Relecture qualité' } })
    expect(enregistrer.disabled).toBe(false)
    fireEvent.click(enregistrer)
    await waitFor(() => expect(save).toHaveBeenCalled())
    const envoyes = save.mock.calls[0][1]
    expect(envoyes).toHaveLength(3)
    expect(envoyes[2]).toMatchObject({ code: '15', libelle: 'Relecture qualité', modification: true, impression: false })
    expect(envoyes[0].transitions).toEqual([{ vers: '30', groupes: [] }])
  })
})
