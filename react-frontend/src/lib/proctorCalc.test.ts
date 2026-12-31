import { describe, expect, it } from 'vitest'
import { calculerProctor, optimumProctor, PROCTOR_COLONNES, saturationProctor } from './proctorCalc'

describe('calculs Proctor (mêmes valeurs que le test serveur)', () => {
  it('EN 13286-2 : ligne P1 de l’exemple du laboratoire', () => {
    const r = calculerProctor('en_13286_2', { masse_moule: 3684, volume_moule: 2105, masse_totale_humide: 8400, masse_contenant: '650,1', masse_contenant_humide: 1640, seconde_pesee: 1602.1 })
    expect(r).toMatchObject({ masse_sol_sec: 952, masse_eau: 37.9, teneur_eau: 3.98, masse_volumique_humide: 2.24, masse_volumique_seche: 2.155 })
  })
  it('NF P 94-093', () => {
    const r = calculerProctor('nf_p94_093', { masse_totale_humide: 5600, masse_moule: 3800, volume_moule: 944, masse_tare: 200, masse_humide_tare: 2000, masse_seche_tare: 1700 })
    expect(r).toMatchObject({ masse_sol_humide: 1800, masse_sol_sec: 1500, masse_eau: 300, teneur_eau: 20, masse_volumique_humide: 1.907, masse_volumique_seche: 1.589 })
    expect(calculerProctor('nf_p94_093', { masse_totale_humide: 5600 }).masse_volumique_seche).toBeNull()
    // Feuille de paillasse du laboratoire, ligne P1 : deux masses de sol sec distinctes.
    const p1 = calculerProctor('nf_p94_093', { masse_totale_humide: 6900, masse_moule: 3671, volume_moule: 2105, masse_tare: 776, masse_humide_tare: 3100, masse_seche_tare: 2742 })
    expect(p1).toMatchObject({ masse_sol_humide: 3229, masse_eau: 358, masse_sol_sec_teneur: 1966, teneur_eau: 18.21, masse_sol_sec: 2731.59, masse_volumique_seche: 1.298 })
  })
  it('colonnes dans l’ordre des feuilles de paillasse', () => {
    expect(PROCTOR_COLONNES.nf_p94_093.map((c) => c.cle)).toEqual(['pourcentage_eau', 'masse_totale_humide', 'masse_moule', 'masse_sol_humide', 'masse_sol_sec', 'volume_moule',
      'masse_volumique_humide', 'masse_volumique_seche', 'masse_tare', 'masse_humide_tare', 'masse_seche_tare', 'masse_eau', 'masse_sol_sec_teneur', 'teneur_eau', 'sr100', 'sr80'])
    expect(PROCTOR_COLONNES.en_13286_2.map((c) => c.cle)).toEqual(['masse_eau_ajoutee', 'masse_moule', 'volume_moule', 'masse_totale_humide', 'masse_volumique_humide',
      'masse_volumique_seche', 'masse_contenant', 'masse_contenant_humide', 'masse_contenant_seche', 'seconde_pesee', 'masse_sol_sec', 'masse_eau', 'teneur_eau'])
  })
  it('saturation et optimum', () => {
    expect(saturationProctor(18.2, 100)).toBe(1.788)
    expect(saturationProctor(18.2, 80)).toBe(1.653)
    expect(optimumProctor([{ w: 26.4, pd: 1.27 }, { w: 18.2, pd: 1.3 }, { w: 20.3, pd: 1.41 }, { w: 22.4, pd: 1.45 }, { w: 24.2, pd: 1.37 }])).toEqual({ w: 22.4, pd: 1.45 })
    expect(optimumProctor([{ w: 4, pd: 2.15 }, { w: 5, pd: 2.25 }, { w: 6.1, pd: 2.2 }, { w: 6.9, pd: 2.25 }, { w: 7.8, pd: 2.34 }])).toEqual({ w: 7.8, pd: 2.34 })
    expect(optimumProctor([{ w: 5, pd: 1.8 }, { w: 9, pd: 2 }])).toEqual({ w: 9, pd: 2 })
    expect(optimumProctor([])).toBeNull()
  })
})
