import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { rapportBCApi, type RapportBC, type RapportBCBonCommande } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'
import { useAuth } from '../../contexts/AuthContext'
import Modal from '../../components/Modal'
import ListTableToolbar from '../../components/ListTableToolbar'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { applyListControlsLocally, useListControls } from '../../hooks/useListControls'
import StatusBadge, { rapportBcStatutBadgeProps } from '../../components/ds/StatusBadge'
import { STATUS_VARIANT_COLORS } from '../../lib/statusVariantColors'
import RapportSignaletiqueFields, {
  EMPTY_SIGNALETIQUE,
  signaletiquePayload,
  type RapportSignaletiqueValue,
} from '../../components/rapport-bc/RapportSignaletiqueFields'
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

function BcPickerModal({
  bcs,
  selected,
  onSelect,
  onClose,
}: {
  bcs: RapportBCBonCommande[]
  selected: number | ''
  onSelect: (id: number) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const filtered = useMemo(() => {
    const s = search.toLowerCase()
    return s ? bcs.filter((bc) => bc.numero.toLowerCase().includes(s) || (bc.client?.name ?? '').toLowerCase().includes(s)) : bcs
  }, [bcs, search])

  return (
    <Modal title="Sélectionner un bon de commande" onClose={onClose} size="wide">
      <input
        autoFocus
        type="search"
        placeholder="Rechercher par numéro ou client…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ width: '100%', marginBottom: 6 }}
      />
      <div className="text-muted" style={{ fontSize: '0.78rem', marginBottom: 8 }}>
        {filtered.length} bon{filtered.length !== 1 ? 's' : ''} de commande
      </div>
      <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
        {filtered.length === 0 && (
          <div className="text-muted" style={{ padding: 32, textAlign: 'center' }}>Aucun BC trouvé.</div>
        )}
        {filtered.map((bc) => (
          <button
            key={bc.id}
            type="button"
            onClick={() => onSelect(bc.id)}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              width: '100%', padding: '12px 16px', background: selected === bc.id ? 'var(--color-accent-soft)' : 'none',
              border: 'none', borderBottom: '1px solid #f3f4f6', cursor: 'pointer', textAlign: 'left',
            }}
          >
            <div>
              <div style={{ fontWeight: 700 }}>
                {bc.numero}
                {bc.dossier?.reference && (
                  <span style={{ fontWeight: 400, fontSize: '0.78rem', color: 'var(--color-primary)', marginLeft: 8 }}>{bc.dossier.reference}</span>
                )}
              </div>
              {bc.client && <div className="text-muted" style={{ fontSize: '0.78rem', marginTop: 1 }}>{bc.client.name}</div>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <span className="text-muted" style={{ fontSize: '0.72rem' }}>{bc.rapport_b_cs_count} rapport{bc.rapport_b_cs_count !== 1 ? 's' : ''}</span>
              {selected === bc.id && <span style={{ color: 'var(--color-primary)', fontWeight: 700 }}>✓</span>}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  )
}

export default function RapportBCListPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const q = searchParams.get('q') ?? ''
  const statutFilter = searchParams.get('statut') ?? ''

  const [showCreate, setShowCreate] = useState(false)
  const [signaletique, setSignaletique] = useState<RapportSignaletiqueValue>(EMPTY_SIGNALETIQUE)
  const [newBcId, setNewBcId] = useState<number | ''>('')
  const [showBcPicker, setShowBcPicker] = useState(false)
  const [toReference, setToReference] = useState<RapportBC | null>(null)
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

  const { data: bcs = [] } = useQuery({
    queryKey: ['rapport-bc-bcs'],
    queryFn: () => rapportBCApi.listBCs(),
    staleTime: 60_000,
  })

  // Stats computed from all rapports
  const stats = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const r of allRapports) {
      counts[r.statut] = (counts[r.statut] ?? 0) + 1
    }
    return {
      total: allRapports.length,
      brouillon: counts['brouillon'] ?? 0,
      preliminaire: counts['preliminaire'] ?? 0,
      valide: counts['valide'] ?? 0,
      archive: counts['archive'] ?? 0,
    }
  }, [allRapports])

  const selectedBc = bcs.find((bc) => bc.id === newBcId)
  const closeCreate = () => { setShowCreate(false); setSignaletique(EMPTY_SIGNALETIQUE); setNewBcId('') }

  const createMut = useMutation({
    mutationFn: () => rapportBCApi.create(Number(newBcId), signaletiquePayload(signaletique)),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc-list-all'] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-list-filtered'] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-bcs'] })
      setShowCreate(false)
      setSignaletique(EMPTY_SIGNALETIQUE)
      setNewBcId('')
      navigate(`/rapport-bc/${created.id}`)
    },
  })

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

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Rapports de mission' }]}
      moduleBarLabel="Rapports de mission"
      title="Rapports de mission"
      subtitle={`${shown.length} rapport${shown.length !== 1 ? 's' : ''}`}
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}>
          + Nouveau rapport
        </button>
      }
    >
      <div className="mission-task-list__filters" role="group" aria-label="Filtrer par statut">
        {TABS.map((tab) => {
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

      {/* Modal création */}
      {showCreate && (
        <Modal title="Nouveau rapport de mission" size="wide" onClose={closeCreate}>
          <div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Sélecteur BC */}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 6 }}>
                  Bon de commande <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowBcPicker(true)}
                  style={{
                    width: '100%', padding: '10px 14px', border: `1px solid ${newBcId ? 'var(--color-primary)' : '#d1d5db'}`,
                    borderRadius: 7, background: newBcId ? 'var(--color-accent-soft)' : '#fafafa',
                    cursor: 'pointer', textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  }}
                >
                  {selectedBc ? (
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#111827' }}>{selectedBc.numero}</div>
                      {selectedBc.client && <div style={{ fontSize: '0.75rem', color: '#6b7280' }}>{selectedBc.client.name}</div>}
                    </div>
                  ) : (
                    <span style={{ color: '#9ca3af', fontSize: '0.88rem' }}>Cliquer pour sélectionner un BC…</span>
                  )}
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ opacity: 0.5, flexShrink: 0 }}><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
                </button>
              </div>
              <RapportSignaletiqueFields
                value={signaletique}
                onChange={setSignaletique}
                onBonCommandeFromOm={(bcId) => setNewBcId(bcId)}
                fallbackClient={selectedBc?.client?.name ?? null}
              />
              <div style={{ fontSize: '0.8rem', color: '#6b7280', background: '#f9fafb', borderRadius: 6, padding: '8px 12px' }}>
                Créé par : <strong>{user?.name ?? '—'}</strong> · Date : <strong>{new Date().toLocaleDateString('fr-FR')}</strong>
              </div>
            </div>
            {createMut.isError && <p className="error">{(createMut.error as Error).message}</p>}
            <div className="crud-actions modal-actions" style={{ marginTop: 20 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={closeCreate}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => createMut.mutate()}
                disabled={createMut.isPending || !newBcId}
              >
                {createMut.isPending ? 'Création…' : 'Créer'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {toReference ? <ReferencerRapportModal rapport={toReference} onClose={() => setToReference(null)} /> : null}

      {/* Modal BC picker */}
      {showBcPicker && (
        <BcPickerModal
          bcs={bcs}
          selected={newBcId}
          onSelect={(id) => {
            // Changer de BC retire un ordre de mission qui n'en fait pas partie.
            if (id !== newBcId) setSignaletique((v) => ({ ...v, ordre_mission_id: null, jalon_article_id: null }))
            setNewBcId(id)
            setShowBcPicker(false)
          }}
          onClose={() => setShowBcPicker(false)}
        />
      )}

      {/* Liste */}
      {isLoading ? <p className="text-muted">Chargement…</p> : null}
      {!isLoading && shown.length === 0 ? (
        <section className="card">
          <p className="text-muted" style={{ margin: 0 }}>
            {q || statutFilter ? 'Aucun rapport trouvé pour ces critères.' : "Aucun rapport créé pour l'instant."}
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
                      <td><StatutBadge statut={r.statut} /></td>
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
