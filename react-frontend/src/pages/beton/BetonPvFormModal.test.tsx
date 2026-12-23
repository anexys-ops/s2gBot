import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { BetonOptions } from '../../api/client'
import BetonPvFormModal from './BetonPvFormModal'

const options = {
  types: [{ value: 'compression', label: 'Compression' }, { value: 'convenance', label: 'Convenance' }],
  classes: ['B25', 'B27'], techniciens: [], centres: [], lieux: ['Poteaux RDC'], types_controle: [],
  rapport_infos_defaut: { methode_serrage: 'Tige de piquage', type_echantillon: 'Ponctuel', preparation_faces: 'A la rectifieuse', duree_avant_demoulage: '', fournisseur: '' },
  natures_controle: [{ value: 'prelevement', label: 'Prélèvement' }, { value: 'etude', label: 'Étude' }],
  types_beton: [{ value: 'compose', label: 'Composé' }, { value: 'livre', label: 'Livré' }, { value: 'confectionne', label: 'Confectionné par l’entreprise' }],
  affaissement_types: [{ value: 'reel', label: 'Affaissement réel' }, { value: 'cisaillement', label: 'Cisaillement' }],
  composition: [{ value: 'ciment', label: 'Ciment' }, { value: 'eau', label: 'Eau' }],
  methodes_serrage: ['Tige de piquage'], types_echantillon: ['Ponctuel', 'Global'], preparations: ['A la rectifieuse', 'Par surfaçage'],
  entreprises: [], livreurs: ['SPAB'], dimensions: ['160*320', '150*300'], statuts_rapport: [],
} as unknown as BetonOptions

const monter = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
    <BetonPvFormModal pv={null} options={options} onClose={() => undefined} onSaved={() => undefined} />
  </QueryClientProvider>,
)

describe('formulaire du PV béton', () => {
  it('signale les champs obligatoires et gère le béton livré', () => {
    monter()
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le PV' }))
    const alerte = screen.getByRole('alert').textContent ?? ''
    for (const champ of ['N° PV', 'Lieu de prélèvement', 'Classe de béton', 'Affaissement réel (mm)', 'Durée de conservation avant démoulage']) expect(alerte).toContain(champ)

    // Béton livré : le tableau de composition est grisé et le choix du livreur apparaît.
    expect((screen.getByLabelText('Ciment — nature') as HTMLInputElement).disabled).toBe(false)
    fireEvent.click(screen.getByLabelText('Livré'))
    expect((screen.getByLabelText('Ciment — nature') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByPlaceholderText('Choisir un livreur')).toBeTruthy()

    // Le nombre d'éprouvettes génère les lignes ; la classe béton rapport reprend la classe.
    fireEvent.change(screen.getByLabelText('Nombre d’éprouvettes *'), { target: { value: '4' } })
    expect(screen.getAllByLabelText(/^Âge de l’éprouvette/)).toHaveLength(4)
    fireEvent.change(screen.getByLabelText('Classe de béton *'), { target: { value: 'B27' } })
    expect((screen.getByLabelText('Classe béton rapport *') as HTMLInputElement).value).toBe('B27')
  })

  it('convenance : le nombre de ST génère le suivi d’affaissement ; imputations multiples', () => {
    monter()
    fireEvent.change(screen.getByLabelText('Type d’essai *'), { target: { value: 'convenance' } })
    fireEvent.change(screen.getByLabelText('Nombre de ST'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Conservation des échantillons / Slump' }))
    expect(screen.getAllByLabelText(/^Affaissement — ligne/)).toHaveLength(3)
    fireEvent.change(screen.getByLabelText('Durée de conservation avant le démoulage — JJ'), { target: { value: '1' } })
    expect((screen.getByLabelText('Durée de conservation avant le démoulage — HH') as HTMLInputElement).value).toBe('00')

    fireEvent.click(screen.getByRole('tab', { name: 'Imputation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    expect(screen.getAllByLabelText(/^Immeuble — ligne/)).toHaveLength(2)
  })
})
