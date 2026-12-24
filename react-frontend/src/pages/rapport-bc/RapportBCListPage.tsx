import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { circuitsApi, rapportBCApi, type RapportBC } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'
import ListTableToolbar from '../../components/ListTableToolbar'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { applyListControlsLocally, useListControls } from '../../hooks/useListControls'
import StatusBadge, { rapportBcStatutBadgeProps } from '../../components/ds/StatusBadge'
import { STATUS_VARIANT_COLORS } from '../../lib/statusVariantColors'
import ReferencerRapportModal from '../../components/rapport-bc/ReferencerRapportModal'

/** Onglets et cartes : libellés et couleurs issus de rapportBcStatutBadgeProps (mêmes que les badges). */
const TABS = [
  { key: '', label: 'Tous' },
  { key: 'referencement', label: 'À référencer' },
  ...(['preliminaire', 'brouillon', 'valide', 'archive'] as const).map((key) => ({ key, label: rapportBcStatutBadgeProps(key).label })),
]

function statCardColors(key: string) {
  return key === '' ? STATUS_VARIANT_COLORS.info : STATUS_VARIANT_COLORS[rapportBcStatutBadgeProps(key).variant ?? 'neutral']
}

function StatutBadge({ statut }: { statut: string }) {
  const st = rapportBcStatutBadgeProps(statut)
  return <StatusBadge variant={st.variant} size="sm">{st.label}</StatusBadge>
}

export default function RapportBCListPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const q = searchParams.get('q') ?? ''
  const statutFilter = searchParams.get('statut') ?? ''

  const [toReference, setToReference] = useState<RapportBC | null>(null)
  // Circuit de validation paramétré : ses statuts remplacent les onglets et les libellés par défaut.
  const { data: circuit } = useQuery({ queryKey: ['circuit', 'rapport_bc'], queryFn: () => circuitsApi.get('rapport_bc'), staleTime: 60_000 })
  const libelles = useMemo(() => new Map((circuit?.parametre ? circuit.statuts : []).map((st) => [st.code, st.libelle])), [circuit])
  const tabs = circuit?.parametre ? [{ key: '', label: 'Tous' }, ...circuit.statuts.map((st) => ({ key: st.code, label: st.libelle }))] : TABS
  const isQueue = statutFilter === 'referencement'

  // Fetch all rapports without filter (for stats)
  const { data: allRapports = [] } = useQuery({
    queryKey: ['rapport-bc-list-all'],
    queryFn: () => rapportBCApi.list(),
    staleTime: 15_000,
  })

  // Fetch filtered rapports for the list
  const { data: rapports = [], isLoading } = useQuery({
    queryKey: ['rapport-bc-list-filtered', q, statutFilter],
    queryFn: () => rapportBCApi.list({ q: q || undefined, statut: statutFilter || undefined }),
    staleTime: 15_000,
  })

  // Stats computed from all rapports
  const stats = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const r of allRapports) {
      counts[r.statut] = (counts[r.statut] ?? 0) + 1
    }
    // Tous les statuts, dont « À référencer » (referencement) — remarque V9 n° 2.
    return { total: allRapports.length, ...counts }
  }, [allRapports])

  const deleteMut = useMutation({
    mutationFn: (id: number) => rapportBCApi.delete(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc-list-all'] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-list-filtered'] })
    },
  })

  const setQ = (val: string) => {
    const next = new URLSearchParams(searchParams)
    if (val) next.set('q', val); else next.delete('q')
    setSearchParams(next, { replace: true })
  }
  const setTab = (val: string) => {
    const next = new URLSearchParams(searchParams)
    if (val) next.set('statut', val); else next.delete('statut')
    next.delete('q')
    setSearchParams(next, { replace: true })
  }

  const listControls = useListControls('rapport-bc')
  const shown = useMemo(
    () => applyListControlsLocally(rapports, listControls, {
      created_at: (r) => r.created_at,
      numero: (r) => r.numero,
      statut: (r) => r.statut,
    }),
    [rapports, listControls],
  )
  const countFor = (key: string) => (key === '' ? stats.total : (stats as Record<string, number>)[key] ?? 0)
  const refreshLists = () => {
    void qc.invalidateQueries({ queryKey: ['rapport-bc-list-all'] })
    void qc.invalidateQueries({ queryKey: ['rapport-bc-list-filtered'] })
  }

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Rapports de mission' }]}
      moduleBarLabel="Rapports de mission"
      title="Rapports de mission"
      subtitle={`${shown.length} rapport${shown.length !== 1 ? 's' : ''}`}
      actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/rapport-bc/circuit')}>Circuit de validation</button>}
    >
      <div className="mission-task-list__filters" role="group" aria-label="Filtrer par statut">
        {tabs.map((tab) => {
          const selected = statutFilter === tab.key
          const c = statCardColors(tab.key)
          return (
            <button
              key={tab.key || 'all'}
              type="button"
              className={`mission-task-list__filter${selected ? ' is-active' : ''}`}
              aria-pressed={selected}
              style={tab.key ? { borderColor: c.color, background: selected ? c.color : c.bg, color: selected ? '#fff' : c.color } : undefined}
              onClick={() => setTab(tab.key)}
            >
              {tab.label} <strong>{countFor(tab.key)}</strong>
            </button>
          )
        })}
      </div>

      <ListTableToolbar
        searchValue={q}
        onSearchChange={setQ}
        searchPlaceholder="Numéro, référence, titre, PV…"
        listControls={listControls}
        sortOptions={['created_at', 'numero', 'statut']}
        periodFilter
      />

      {toReference ? <ReferencerRapportModal rapport={toReference} onClose={() => { setToReference(null); refreshLists() }} /> : null}

      {/* Liste */}
      {isLoading ? <p className="text-muted">Chargement…</p> : null}
      {!isLoading && shown.length === 0 ? (
        <section className="card">
          <p className="text-muted" style={{ margin: 0 }}>
            {q || statutFilter ? 'Aucun rapport trouvé pour ces critères.' : "Aucun rapport pour l'instant : les rapports arrivent depuis la tâche « Rapport » (bouton « Passer en Référencement »)."}
          </p>
        </section>
      ) : null}

      {shown.length > 0 ? (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Numéro</th>
                  {isQueue ? <>
                    <th>Client</th>
                    <th>Chantier</th>
                    <th>N° PV</th>
                    <th>Réf. labo</th>
                    <th>Jalon</th>
                    <th>Titre</th>
                    <th>Transmis le</th>
                  </> : <>
                    <th>Référence</th>
                    <th>Titre</th>
                    <th>Statut</th>
                    <th>BC</th>
                    <th>Créé par</th>
                    <th>Créé le</th>
                    <th>Tâches</th>
                  </>}
                  <th className="data-table__actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r: RapportBC) => (
                  <tr key={r.id} className="table-row-link" onClick={() => navigate(`/rapport-bc/${r.id}`)}>
                    <td className="data-table__code">
                      {r.numero}
                      {r.latest_version ? <span className="text-muted"> · v{r.latest_version.version_number}</span> : null}
                    </td>
                    {isQueue ? <>
                      <td>{r.client?.name ?? '—'}</td>
                      <td>{r.chantier?.name ?? '—'}</td>
                      <td>{r.numero_pv ?? '—'}</td>
                      <td>{r.reference_labo ?? '—'}</td>
                      <td>{r.jalon_label ?? '—'}</td>
                      <td>{r.titre ?? '—'}</td>
                      <td>{formatAppDate(r.updated_at ?? r.created_at)}</td>
                    </> : <>
                      <td>{r.reference_rapport ?? '—'}</td>
                      <td>{r.titre ?? '—'}</td>
                      <td>{libelles.has(r.statut) ? <StatusBadge variant={rapportBcStatutBadgeProps(r.statut).variant} size="sm">{libelles.get(r.statut)}</StatusBadge> : <StatutBadge statut={r.statut} />}</td>
                      <td>{r.bon_commande?.numero ?? '—'}</td>
                      <td>{r.created_by?.name ?? '—'}</td>
                      <td>{formatAppDate(r.created_at)}</td>
                      <td>{r.taches_count ?? 0}</td>
                    </>}
                    <td className="data-table__actions" onClick={(e) => e.stopPropagation()}>
                      <div className="crud-actions">
                        {r.statut === 'referencement' ? (
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => setToReference(r)}>Référencer</button>
                        ) : null}
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate(`/rapport-bc/${r.id}`)}>Ouvrir</button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => { if (window.confirm(`Supprimer ${r.numero} ?`)) deleteMut.mutate(r.id) }}
                        >
                          Supprimer
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </ModuleEntityShell>
  )
}
