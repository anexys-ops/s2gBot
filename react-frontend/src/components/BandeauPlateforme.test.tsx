import { describe, expect, it } from 'vitest'
import { lirePlateforme } from './BandeauPlateforme'

describe('lirePlateforme', () => {
  it('reconnaît la plateforme de tests', () => {
    expect(lirePlateforme({ plateforme: 'test' })).toBe('test')
  })
  it('vaut prod par défaut', () => {
    expect(lirePlateforme({ plateforme: 'prod' })).toBe('prod')
    expect(lirePlateforme({})).toBe('prod')
    expect(lirePlateforme(null)).toBe('prod')
    expect(lirePlateforme({ plateforme: 'autre' })).toBe('prod')
  })
})
