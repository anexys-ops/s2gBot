import { describe, expect, it } from 'vitest'
import { stickerPvLabel, stickerSampleRef } from './SampleLabelPrint'

describe('stickerSampleRef', () => {
  it('affiche la Réf. labo du jalon, jamais le transco (V10 n° 1)', () => {
    expect(stickerSampleRef({ fold: 'FOLD-1', transco: 'S2GPRODUITSS-10000006', lab_reference: '0002/EF/2026', reception_batch_total: 2 })).toBe('0002/EF/2026')
  })
  it('falls back to the FOLD before the lab reference exists', () => {
    expect(stickerSampleRef({ fold: 'FOLD-1', transco: 'S2GPRODUITSS-10000006', lab_reference: null })).toBe('FOLD-1')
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
