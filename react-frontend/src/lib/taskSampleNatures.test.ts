import { describe, expect, it } from 'vitest'
import { naturesFromAnswers } from './taskSampleCount'

describe('naturesFromAnswers', () => {
  it('lit le tableau « Nature d’échantillons » dans l’ordre des numéros', () => {
    expect(naturesFromAnswers({
      nombre_d_echantillons: 3,
      nature_d_echantillons: [
        { nature: 'GNF1 0/40mm', numero_d_echantillon: '3' },
        { nature: 'GNF2 0/40mm', numero_d_echantillon: '1' },
        { nature: ' GNF2 0/40mm ', numero_d_echantillon: '2' },
      ],
    })).toEqual(['GNF2 0/40mm', 'GNF2 0/40mm', 'GNF1 0/40mm'])
  })

  it('renvoie une liste vide sans tableau de natures', () => {
    expect(naturesFromAnswers({ nombre_d_echantillons: 2 })).toEqual([])
    expect(naturesFromAnswers(null)).toEqual([])
  })
})
