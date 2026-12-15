import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { rapportBCApi, type MissionTask } from '../../api/client'
import StatusBadge, { rapportBcStatutBadgeProps } from '../ds/StatusBadge'

/** Une tâche « Rapport » : libellé de la ligne OM / de l'article contenant « rapport ». */
export function isRapportTask(task: MissionTask): boolean {
  const labels = [task.ordreMissionLigne?.libelle, task.ordreMissionLigne?.article?.libelle]
  return labels.some((l) => typeof l === 'string' && /rapport/i.test(l))
}

/**
 * Circuit du rapport (remarques V8) : le responsable du service joint le rapport à sa tâche
 * et la passe en « 05 – Référencement » ; l'assistante technique la retrouve ensuite dans
 * Rapports de mission › À référencer.
 */
export default function TaskRapportSection({ task, onDone }: { task: MissionTask; onDone: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const pvDefault = (task.pv_numbers ?? []).join(', ')
  const isLabo = task.ordreMissionLigne?.ordreMission?.type === 'labo'
  const [file, setFile] = useState<File | null>(null)
  const [titre, setTitre] = useState('')
  const [numeroPv, setNumeroPv] = useState(pvDefault)
  const [refLabo, setRefLabo] = useState(task.lab_reference ?? '')
  const [pageGarde, setPageGarde] = useState(isLabo ? 'laboratoire' : 'in_situ')

  const { data: byTask, isLoading } = useQuery({
    queryKey: ['rapport-bc-by-task', task.id],
    queryFn: () => rapportBCApi.byTask(task.id),
  })
  const rapport = byTask?.rapport ?? null
  // PV et réf. labo de l'opération (mission terrain / tâches labo), si non saisis.
  useEffect(() => {
    if (!byTask) return
    if (byTask.numero_pv) setNumeroPv((v) => v || byTask.numero_pv || '')
    if (byTask.reference_labo) setRefLabo((v) => v || byTask.reference_labo || '')
  }, [byTask])

  const send = useMutation({
    mutationFn: () => rapportBCApi.sendToReferencement(task.id, {
      file, titre, numero_pv: numeroPv, reference_labo: refLabo, page_garde_type: pageGarde,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['rapport-bc-by-task', task.id] })
      await queryClient.invalidateQueries({ queryKey: ['rapport-bc'] })
      onDone()
    },
  })

  if (isLoading) return null

  const referenced = rapport && rapport.statut !== 'referencement' && rapport.reference_rapport
  const hasSource = Boolean(rapport?.versions?.some((v) => v.kind === 'source'))

  return (
    <div className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <h4 style={{ margin: 0 }}>Rapport</h4>
        {rapport ? (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <StatusBadge {...rapportBcStatutBadgeProps(rapport.statut)} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate(`/rapport-bc/${rapport.id}`)}>
              ↗ {rapport.reference_rapport || rapport.numero}
            </button>
          </div>
        ) : null}
      </div>
      {referenced ? (
        <p className="muted" style={{ marginBottom: 0 }}>Rapport référencé : <strong>{rapport.reference_rapport}</strong>.</p>
      ) : (
        <>
          <p className="muted" style={{ marginTop: '0.4rem' }}>
            {rapport?.statut === 'referencement'
              ? 'Rapport transmis à l’assistante technique pour référencement. Vous pouvez encore remplacer le fichier.'
              : 'Joignez le rapport puis passez la tâche en « Référencement » : l’assistante technique choisira le chargé d’affaires et le système générera la référence et la page de garde.'}
          </p>
          <div className="form-grid-2">
            <label className="form-group">Rapport (PDF){hasSource ? ' — remplacer' : ''}
              <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <label className="form-group">Titre du rapport
              <input type="text" value={titre} placeholder={rapport?.titre ?? task.jalon_context?.label ?? ''} onChange={(e) => setTitre(e.target.value)} />
            </label>
            <label className="form-group">N° PV
              <input type="text" value={numeroPv} onChange={(e) => setNumeroPv(e.target.value)} />
            </label>
            <label className="form-group">Réf. labo
              <input type="text" value={refLabo} onChange={(e) => setRefLabo(e.target.value)} />
            </label>
            <label className="form-group">Page de garde
              <select value={pageGarde} onChange={(e) => setPageGarde(e.target.value)}>
                <option value="in_situ">In situ</option>
                <option value="laboratoire">Laboratoire</option>
              </select>
            </label>
          </div>
          {send.error ? <p className="error">{(send.error as Error).message}</p> : null}
          <div className="crud-actions">
            <button type="button" className="btn btn-primary" disabled={send.isPending || (!file && !hasSource)} onClick={() => send.mutate()}>
              {send.isPending ? 'Envoi…' : rapport?.statut === 'referencement' ? 'Mettre à jour' : 'Passer en Référencement'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
