import { describe, expect, it } from 'vitest'
import { stickerPvLabel, stickerSampleRef } from './SampleLabelPrint'

describe('stickerSampleRef', () => {
  it('formats « transco - nombre d’échantillons »', () => {
    expect(stickerSampleRef({ fold: 'FOLD-1', transco: 'S2GPRODUITSS-10000006', reception_batch_total: 2 })).toBe('S2GPRODUITSS-10000006 - 2')
  })
  it('falls back to the FOLD before reception', () => {
    expect(stickerSampleRef({ fold: 'FOLD-1', transco: null })).toBe('FOLD-1')
  })
})

describe('stickerPvLabel', () => {
  it('prints the field mission PV numbers', () => {
    expect(stickerPvLabel({ fold: 'FOLD-1', pv_numbers: ['PR111', '0152820'] })).toBe('PV PR111, 0152820')
  })
  it('returns null without PV', () => {
    expect(stickerPvLabel({ fold: 'FOLD-1', pv_numbers: [] })).toBeNull()
  })
})
