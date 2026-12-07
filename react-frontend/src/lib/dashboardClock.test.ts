import { describe, expect, it } from 'vitest'
import { dashboardClockParts } from './dashboardClock'

describe('dashboardClockParts', () => {
  it('formate heure, date grégorienne et hégirienne (heure du Maroc)', () => {
    const c = dashboardClockParts(new Date('2026-12-07T09:05:00Z'))
    expect(c.time).toBe('10:05')
    expect(c.gregorian).toBe('Lundi 7 décembre 2026')
    expect(c.hijri).toMatch(/1448/)
  })
})
