import { describe, expect, it } from 'vitest'
import { calculerBeton, dateEssaiBeton, dureeBetonLisible, dureeBetonSecondes, receptionBetonProposee } from './betonCalc'

describe('calculs béton (mêmes valeurs que le test serveur)', () => {
  it('compression', () => {
    const r = calculerBeton('compression', { d1: 160, d2: 160, d3: 160, d4: 160, d5: 160, d6: 160, h1: 320, h2: 320, h3: 320, masse: 15.5, charge: 600 })
    expect(r).toEqual({ moyen_diametre: 160, moyen_hauteur: 320, masse_volumique: 2410, resistance: 29.84 })
  })
  it('convenance avec d2 vide : diamètre moyen = d1', () => {
    const r = calculerBeton('convenance', { d1: 150, h1: 300, masse: 12.8, charge: 450 })
    expect(r.moyen_diametre).toBe(150)
    expect(r.resistance).toBe(25.46)
  })
  it('fendage et flexion', () => {
    expect(calculerBeton('fendage', { d1: 160, h1: 320, charge: 250000 }).resistance).toBe(3.1)
    expect(calculerBeton('flexion', { d1: 100, d2: 100, h1: 300, charge: 15000 }).resistance).toBe(4.5)
  })
  it("date d'essai = prélèvement + âge", () => {
    expect(dateEssaiBeton('2026-12-17', 7, 'J')).toBe('2026-12-24')
    expect(dateEssaiBeton('2026-12-17', 28, 'J')).toBe('2027-01-14')
    expect(dateEssaiBeton('2026-12-17', 36, 'H')).toBe('2026-12-18')
  })
  it('hauteur moyenne : h1 seule dès que h2 ou h3 vaut 0', () => {
    expect(calculerBeton('compression', { d1: 160, h1: 320, h2: 322, h3: 0 }).moyen_hauteur).toBe(320)
    expect(calculerBeton('compression', { d1: 160, h1: 320, h2: 0, h3: 322 }).moyen_hauteur).toBe(320)
    expect(calculerBeton('compression', { d1: 160, h1: 320, h2: 321, h3: 322 }).moyen_hauteur).toBe(321)
  })
  it('durée JJ HH MM SS et date de réception proposée', () => {
    expect(dureeBetonSecondes('01 12 00 00')).toBe(129600)
    expect(dureeBetonSecondes('24 h')).toBeNull()
    expect(dureeBetonLisible('01 12 00 00')).toBe('1 j 12 h 00 min 00 s')
    expect(receptionBetonProposee('2026-12-15', '', '01 12 00 00')).toBe('2026-12-16')
    expect(receptionBetonProposee('2026-12-15', '15:30', '01 12 00 00')).toBe('2026-12-17')
    expect(receptionBetonProposee('2026-12-15', '', '')).toBe('2026-12-15')
  })
  it('âge en jours et heures : la date d’essai part de l’heure de coulage dès qu’il y a des heures', () => {
    expect(dateEssaiBeton('2026-12-10', 7, 'J')).toBe('2026-12-17')
    expect(dateEssaiBeton('2026-12-10', 7, 'J', 8, '20:00')).toBe('2026-12-18')
    expect(dateEssaiBeton('2026-12-10', 7, 'J', 8, '')).toBe('2026-12-17')
    expect(dateEssaiBeton('2026-12-10', 16, 'H', 0, '20:00')).toBe('2026-12-11')
  })
})
