import { describe, expect, it } from 'vitest'
import type { MissionTask } from '../../api/client'
import { groupTasksByDossierJalonProduit } from './MissionTasksListPage'

function task(id: number, dossierId: number, reference: string, planned: string | null): MissionTask {
  return {
    id,
    statut: 'todo',
    planned_date: planned,
    ordreMissionLigne: {
      ordreMission: { id: dossierId, numero: `OM-${dossierId}`, dossier_id: dossierId, dossier: { id: dossierId, reference } },
    },
  } as unknown as MissionTask
}

describe('groupTasksByDossierJalonProduit', () => {
  const tasks = [
    task(1, 1, 'DOS-0001', '2026-11-10'),
    task(2, 2, 'DOS-0002', '2026-11-25'),
    task(3, 1, 'DOS-0001', '2026-11-20'),
    task(4, 3, 'DOS-0003', null),
  ]

  it('shows the most recently scheduled dossiers and tasks first by default', () => {
    const groups = groupTasksByDossierJalonProduit(tasks)
    expect(groups.map((g) => g.reference)).toEqual(['DOS-0002', 'DOS-0001', 'DOS-0003'])
    expect(groups[1].jalons[0].produits[0].tasks.map((t) => t.id)).toEqual([3, 1])
  })

  it('can still sort by dossier number', () => {
    expect(groupTasksByDossierJalonProduit(tasks, 'dossier').map((g) => g.reference)).toEqual(['DOS-0001', 'DOS-0002', 'DOS-0003'])
  })
})
