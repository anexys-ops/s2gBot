import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { compactageApi, type CompactageCommentaire } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import CircuitEditor from '../../components/circuit/CircuitEditor'
import CompactageTabs from './CompactageTabs'

/** Essai de compactage — paramétrage : circuit de validation des rapports et commentaires types. */
export default function CompactageParametragePage() {
  const [vue, setVue] = useState<'circuit' | 'commentaires'>('circuit')
  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Essai de compactage', to: '/compactage/pvs' }, { label: 'Paramétrage' }]}
      moduleBarLabel="Laboratoire — Essai de compactage"
      title="Paramétrage de l’essai de compactage"
      subtitle="Les signataires des rapports sont ceux du centre, paramétrés dans Contrôle de béton → Paramétrage → Signataires."
    >
      <CompactageTabs />
      <div className="crud-actions" style={{ marginBottom: '0.75rem' }}>
        <button type="button" aria-pressed={vue === 'circuit'} className={`beton-type${vue === 'circuit' ? ' beton-type--active' : ''}`} onClick={() => setVue('circuit')}>Circuit de validation</button>
        <button type="button" aria-pressed={vue === 'commentaires'} className={`beton-type${vue === 'commentaires' ? ' beton-type--active' : ''}`} onClick={() => setVue('commentaires')}>Commentaires types</button>
      </div>
      {vue === 'circuit' ? <CircuitEditor module="compactage" /> : <Commentaires />}
    </ModuleEntityShell>
  )
}

function Commentaires() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['compactage', 'commentaires'], queryFn: compactageApi.commentaires })
  const { data: options } = useQuery({ queryKey: ['compactage', 'options'], queryFn: compactageApi.options })
  const [editing, setEditing] = useState<{ id: number; libelle: string } | null>(null)
  const update = useMutation({
    mutationFn: (c: CompactageCommentaire) => compactageApi.modifierCommentaire(c.id, { libelle: c.libelle, actif: c.actif }),
    onSuccess: () => { setEditing(null); qc.invalidateQueries({ queryKey: ['compactage'] }) },
  })
  const peut = options?.peut_configurer ?? false
  if (isLoading) return <p className="muted">Chargement…</p>
  return (
    <>
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {update.error ? <p className="error">{(update.error as Error).message}</p> : null}
      <p className="muted" style={{ marginTop: 0 }}>Le premier commentaire est proposé par défaut. Les points cochés avec le bouton « Points » s’insèrent après « sur » ou après « zones de prélèvements ».</p>
      <section className="card card--flush">
        <div className="table-wrap">
          <table className="data-table data-table--compact">
            <thead><tr><th>Code</th><th>Libellé</th><th>État</th>{peut ? <th aria-label="Actions" /> : null}</tr></thead>
            <tbody>
              {(data?.data ?? []).map((c) => (
                <tr key={c.id} style={c.actif ? undefined : { opacity: 0.55 }}>
                  <td><span className="code-badge">{c.code}</span></td>
                  <td>{editing?.id === c.id ? <input value={editing.libelle} maxLength={500} aria-label={`Libellé du commentaire ${c.code}`} autoFocus style={{ width: '100%' }} onChange={(e) => setEditing({ id: c.id, libelle: e.target.value })} /> : c.libelle}</td>
                  <td>{c.actif ? 'Proposé' : 'Masqué'}</td>
                  {peut ? (
                    <td className="data-table__actions">
                      {editing?.id === c.id ? (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" disabled={update.isPending || !editing.libelle.trim()} onClick={() => update.mutate({ ...c, libelle: editing.libelle.trim() })}>Enregistrer</button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Annuler</button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing({ id: c.id, libelle: c.libelle })}>Modifier</button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={update.isPending} onClick={() => update.mutate({ ...c, actif: !c.actif })}>{c.actif ? 'Masquer' : 'Proposer'}</button>
                        </>
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
