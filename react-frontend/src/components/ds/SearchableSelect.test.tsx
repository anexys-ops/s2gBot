import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import SearchableSelect, { filtrerChoix, LETTRES_MIN, RESULTATS_MAX } from './SearchableSelect'
import { PaginationBar } from '../ListTableToolbar'

const grande = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, label: i < 15 ? `Béton Atlas ${i + 1}` : `Client ${i + 1}` }))

describe('filtrerChoix', () => {
  it('montre toute une petite liste sans saisie', () => {
    const petite = grande.slice(0, 5)
    expect(filtrerChoix(petite, '').visibles).toHaveLength(5)
  })

  it('attend 3 lettres sur une grande liste puis limite à 10 résultats', () => {
    expect(filtrerChoix(grande, 'be')).toMatchObject({ visibles: [], attente: true })
    const r = filtrerChoix(grande, 'beton') // sans accent
    expect(r.attente).toBe(false)
    expect(r.visibles).toHaveLength(RESULTATS_MAX)
    expect(r.total).toBe(15)
    expect(LETTRES_MIN).toBe(3)
  })
})

describe('SearchableSelect — grande liste', () => {
  it('n’affiche les choix qu’après 3 lettres', () => {
    const onChange = vi.fn()
    render(<SearchableSelect options={grande} value="" onChange={onChange} emptyLabel="Tous les clients" />)
    fireEvent.click(screen.getByRole('button', { name: /Tous les clients/ }))
    expect(screen.getByText(/Saisissez au moins 3 lettres pour chercher parmi 200 choix/)).toBeInTheDocument()
    expect(screen.queryByText('Client 42')).not.toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Rechercher…'), { target: { value: 'atlas' } })
    expect(screen.getByText('Béton Atlas 1')).toBeInTheDocument()
    expect(screen.getByText(/10 premiers résultats sur 15/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('Béton Atlas 3'))
    expect(onChange).toHaveBeenCalledWith(3)
  })
})

describe('PaginationBar — lignes par page', () => {
  it('propose 25, 50 et 100 et revient en page 1', () => {
    const onPage = vi.fn()
    const onPerPage = vi.fn()
    render(<PaginationBar page={3} lastPage={8} onPage={onPage} perPage={25} onPerPage={onPerPage} total={190} />)
    const select = screen.getByLabelText('Lignes par page') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['25', '50', '100'])
    fireEvent.change(select, { target: { value: '100' } })
    expect(onPerPage).toHaveBeenCalledWith(100)
    expect(onPage).toHaveBeenCalledWith(1)
    expect(screen.getByText('190 au total')).toBeInTheDocument()
  })

  it('reste visible sur une seule page quand 100 est choisi', () => {
    const { container, rerender } = render(<PaginationBar page={1} lastPage={1} onPage={() => {}} perPage={100} onPerPage={() => {}} total={60} />)
    expect(container.querySelector('.pagination-bar')).not.toBeNull()
    rerender(<PaginationBar page={1} lastPage={1} onPage={() => {}} perPage={25} onPerPage={() => {}} total={12} />)
    expect(container.querySelector('.pagination-bar')).toBeNull()
  })
})
