/**
 * OrdresMissionPage
 *
 * Tableau de bord des ordres de mission (labo / technicien / ingénieur).
 * Génération depuis un bon de commande.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { bonsCommandeApi, ordresMissionApi, type OrdreMission } from '../../api/client'
import Modal from '../../components/Modal'
import SearchableSelect from '../../components/ds/SearchableSelect'
import ClickableStatusBadge from '../../components/ds/ClickableStatusBadge'
import StatusBadge, { ordreMissionStatutBadgeProps, ORDRE_MISSION_STATUT_LABELS } from '../../components/ds/StatusBadge'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import StatusChangeModal from '../../components/StatusChangeModal'
import OdmGenerationModal from '../../components/ordres-mission/OdmGenerationModal'
import ListTableToolbar from '../../components/ListTableToolbar'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useListControls } from '../../hooks/useListControls'
import { useAuth } from '../../contexts/AuthContext'
import { canManageValidation } from '../../lib/rolePermissions'
import { ordreMissionBonCommande, ordreMissionDossier, ordreMissionDossierId } from '../../lib/ordreMissionDisplay'
import { formatAppDate } from '../../lib/appLocale'

const TYPE_ORDER = ['technicien', 'labo', 'ingenieur'] as const
type OmType = (typeof TYPE_ORDER)[number]

const TYPE_META: Record<OmType, { label: string; color: string; bg: string; short: string }> = {
  technicien: { label: 'Techniciens (terrain)', color: '#f59e0b', bg: '#fef3c7', short: 'Terrain' },
  labo:       { label: 'Laboratoire', color: '#10b981', bg: '#d1fae5', short: 'Labo' },
  ingenieur:  { label: 'Ingénieurs', color: '#3b82f6', bg: '#dbeafe', short: 'Ingénierie' },
}

const CONTEXT_META: Record<string, { moduleBar: string; subtitle: string }> = {
  terrain: { moduleBar: 'Terrain — Ordres de mission', subtitle: 'Techniciens, laboratoire et ingénierie pour un même devis / BC.' },
  labo: { moduleBar: 'Laboratoire — Ordres de mission', subtitle: 'Techniciens, laboratoire et ingénierie pour un même devis / BC.' },
  ingenierie: { moduleBar: 'Ingénierie — Ordres de mission', subtitle: 'Techniciens, laboratoire et ingénierie pour un même devis / BC.' },
  default: { moduleBar: 'Ordres de mission', subtitle: 'Un OdM par type (terrain, labo, ingénieur) pour chaque bon de commande.' },
}

function parseOmType(value: string | null): OmType | '' {
  if (value === 'technicien' || value === 'labo' || value === 'ingenieur') return value
  return ''
}

const STATUT_META: Record<string, string> = ORDRE_MISSION_STATUT_LABELS

const STATUTS = ['brouillon', 'planifie', 'en_cours', 'termine', 'annule'] as const

const statusOptions = STATUTS.map((value) => ({ value, label: STATUT_META[value] ?? value }))

function TypeBadge({ type }: { type: string }) {
  const meta =
    type in TYPE_META
      ? TYPE_META[type as OmType]
      : { label: type, color: '#6b7280', bg: '#f3f4f6', short: type }
  return (
    <span style={{ padding: '0.15rem 0.5rem', borderRadius: 12, fontSize: '0.78rem', fontWeight: 600, color: meta.color, background: meta.bg }}>
      {meta.label}
    </span>
  )
}

type ReceptionState = 'recus' | 'transit' | 'partiel' | 'attente'

/**
 * État de réception d'un OdM, compté en jalons. « En attente de réception » (remarque V6 n° 4) :
 * un jalon a sa mission terrain terminée, mais ses étiquettes ne sont pas encore générées.
 */
function receptionState(om: OrdreMission): ReceptionState {
  const r = om.reception
  if (!r) return 'attente'
  if ((r.jalons_en_attente_reception ?? 0) > 0) return 'transit'
  if (!r.jalons_receptionnes) return 'attente'
  return r.jalons_receptionnes >= r.jalons ? 'recus' : 'partiel'
}

const RECEPTION_META: Record<ReceptionState, { label: string; variant: 'success' | 'warning' | 'info' | 'neutral' }> = {
  recus: { label: 'Réceptionné', variant: 'success' },
  transit: { label: 'En attente de réception', variant: 'info' },
  partiel: { label: 'Partiel', variant: 'warning' },
  attente: { label: 'En attente du terrain', variant: 'neutral' },
}

function abbreviatedList(values: string[], max = 2): string {
  return values.slice(0, max).join(', ') + (values.length > max ? ` +${values.length - max}` : '')
}

/** Colonne « Réception » : jalons réceptionnés (nom, n° transco, n° PV), comme la vue « Jalons réceptionnés ». */
function ReceptionCell({ om }: { om: OrdreMission }) {
  const r = om.reception
  if (!r || !r.jalons) return <span className="text-muted">—</span>
  const state = receptionState(om)
  const recus = (r.groupes ?? []).filter((g) => g.recu)
  return (
    <div className="om-reception-cell">
      <StatusBadge variant={RECEPTION_META[state].variant} size="sm">
        {RECEPTION_META[state].label} · {state === 'transit'
          ? `${r.jalons_en_attente_reception}/${r.jalons} jalon${r.jalons > 1 ? 's' : ''} à réceptionner`
          : `${r.jalons_receptionnes}/${r.jalons} jalon${r.jalons > 1 ? 's' : ''}`}
      </StatusBadge>
      {recus.length > 0 ? (
        <div className="om-reception-cell__line" title={recus.map((g) => g.libelle).join('\n')}>
          {abbreviatedList(recus.map((g) => g.libelle))}
        </div>
      ) : null}
      {(r.lab_references ?? []).length > 0 ? (
        <div className="om-reception-cell__line" title={(r.lab_references ?? []).join(', ')}>
          Réf. labo <strong>{abbreviatedList(r.lab_references ?? [])}</strong>
        </div>
      ) : null}
      {r.numeros_reception.length > 0 ? (
        <div className="text-muted om-reception-cell__line" title={r.numeros_reception.join(', ')}>
          Transco {abbreviatedList(r.numeros_reception)}
        </div>
      ) : null}
      {r.pv_numbers.length > 0 ? (
        <div className="text-muted om-reception-cell__line" title={r.pv_numbers.join(', ')}>
          PV {abbreviatedList(r.pv_numbers)}
        </div>
      ) : null}
    </div>
  )
}

export default function OrdresMissionPage() {
  const qc = useQueryClient()
  const { user } = useAuth()
  const isLab = user?.role === 'lab_admin' || user?.role === 'lab_technician'
  const [searchParams, setSearchParams] = useSearchParams()
  const [statusModalOm, setStatusModalOm] = useState<{ id: number; numero: string; statut: string } | null>(null)
  const bcFilterFromUrl = searchParams.get('bon_commande_id')
  const contextFromUrl = searchParams.get('context') ?? 'default'
  const typeFromUrl = parseOmType(searchParams.get('type'))
  const [typeFilter, setTypeFilter] = useState<OmType | ''>(() => typeFromUrl)
  const [statutFilter, setStatutFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [receptionFilter, setReceptionFilter] = useState<'' | ReceptionState>('')
  const listControls = useListControls('ordres-mission')
  const [showGenerationModal, setShowGenerationModal] = useState(false)
  const [selectedBcForGeneration, setSelectedBcForGeneration] = useState<number | null>(null)
  const [bcSearch, setBcSearch] = useState('')
  const debouncedBcSearch = useDebouncedValue(bcSearch, 300)
  const [bcClientFilter, setBcClientFilter] = useState('')
  const [bcSiteFilter, setBcSiteFilter] = useState('')

  useEffect(() => {
    setTypeFilter(typeFromUrl)
  }, [typeFromUrl])

  const contextMeta = CONTEXT_META[contextFromUrl] ?? CONTEXT_META.default

  function setTypeFilterAndUrl(next: OmType | '') {
    setTypeFilter(next)
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      if (next) params.set('type', next)
      else params.delete('type')
      return params
    }, { replace: true })
  }

  const { data: ordres = [], isLoading } = useQuery({
    // Tous statuts chargés : le filtre statut est local pour afficher le compteur de chaque bouton.
    queryKey: ['ordres-mission', typeFilter, bcFilterFromUrl, listControls.params],
    queryFn: () =>
      ordresMissionApi.list({
        type: typeFilter || undefined,
        bon_commande_id: bcFilterFromUrl ? Number(bcFilterFromUrl) : undefined,
        ...listControls.params,
      }),
    staleTime: 30_000,
  })

  const { data: bonsCommande = [] } = useQuery({
    queryKey: ['bons-commande', 'for-om', debouncedBcSearch],
    queryFn: async () => {
      const search = debouncedBcSearch.trim() || undefined
      const [confirmes, enCours] = await Promise.all([
        bonsCommandeApi.list({ statut: 'confirme', search }),
        bonsCommandeApi.list({ statut: 'en_cours', search }),
      ])
      const byId = new Map<number, (typeof confirmes)[number]>()
      for (const bc of [...confirmes, ...enCours]) {
        byId.set(bc.id, bc)
      }
      return [...byId.values()].sort((a, b) => b.id - a.id)
    },
    enabled: showGenerationModal,
    staleTime: 60_000,
  })

  const bcClientOptions = useMemo(() => {
    const names = new Set<string>()
    bonsCommande.forEach((bc) => { if (bc.client?.name) names.add(bc.client.name) })
    return [...names].sort((a, b) => a.localeCompare(b, 'fr')).map((name) => ({ id: name, label: name }))
  }, [bonsCommande])

  const bcSiteOptions = useMemo(() => {
    const names = new Set<string>()
    bonsCommande.forEach((bc) => {
      if (bcClientFilter && bc.client?.name !== bcClientFilter) return
      if (bc.dossier?.site?.name) names.add(bc.dossier.site.name)
    })
    return [...names].sort((a, b) => a.localeCompare(b, 'fr')).map((name) => ({ id: name, label: name }))
  }, [bonsCommande, bcClientFilter])

  const filteredBonsCommande = useMemo(
    () =>
      bonsCommande.filter(
        (bc) =>
          (!bcClientFilter || bc.client?.name === bcClientFilter) &&
          (!bcSiteFilter || bc.dossier?.site?.name === bcSiteFilter),
      ),
    [bonsCommande, bcClientFilter, bcSiteFilter],
  )

  const deleteMut = useMutation({
    mutationFn: (id: number) => ordresMissionApi.delete(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ordres-mission'] }),
    onError: (error) => window.alert((error as Error).message),
  })

  const updateStatutMut = useMutation({
    mutationFn: ({ id, statut }: { id: number; statut: OrdreMission['statut'] }) =>
      ordresMissionApi.update(id, { statut }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['ordres-mission'] })
      void qc.invalidateQueries({ queryKey: ['ordres-mission', vars.id] })
      void qc.invalidateQueries({ queryKey: ['terrain-tasks'] })
      setStatusModalOm(null)
    },
  })

  const stats = TYPE_ORDER.map((type) => ({
    type,
    total: ordres.filter((o) => o.type === type).length,
    en_cours: ordres.filter((o) => o.type === type && o.statut === 'en_cours').length,
  }))

  const statutCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 }
    for (const o of ordres) {
      if (typeFilter && o.type !== typeFilter) continue
      counts.all++
      counts[o.statut] = (counts[o.statut] ?? 0) + 1
    }
    return counts
  }, [ordres, typeFilter])

  /** Ordre fourni par l'API (tri commun « Trier par ») ; recherche locale sur numéro, client, dossier, chantier, BC. */
  const displayedOrdres = useMemo(() => {
    const needle = searchInput.trim().toLowerCase()
    return ordres.filter((o) => {
      if (typeFilter && o.type !== typeFilter) return false
      if (statutFilter && o.statut !== statutFilter) return false
      if (receptionFilter && receptionState(o) !== receptionFilter) return false
      if (!needle) return true
      const dossier = ordreMissionDossier(o)
      return [
        o.numero,
        o.client?.name,
        dossier?.reference,
        o.site?.name ?? dossier?.site?.name,
        ordreMissionBonCommande(o)?.numero,
        ...(o.reception?.pv_numbers ?? []),
        ...(o.reception?.numeros_reception ?? []),
        ...(o.reception?.groupes ?? []).filter((g) => g.recu).map((g) => g.libelle),
      ].some((v) => (v ?? '').toLowerCase().includes(needle))
    })
  }, [ordres, typeFilter, statutFilter, searchInput, receptionFilter])

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Ordres de mission' }]}
      moduleBarLabel={contextMeta.moduleBar}
      title="Ordres de mission"
      subtitle={
        bcFilterFromUrl
          ? `${displayedOrdres.length} ordre(s) pour le BC #${bcFilterFromUrl} — ${contextMeta.subtitle}`
          : `${displayedOrdres.length} ordre(s) affiché(s) — ${contextMeta.subtitle}`
      }
      actions={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowGenerationModal(true)}>
          ⚡ Générer depuis BC
        </button>
      }
    >
      {/* 3 sections OdM (terrain / labo / ingénieur) — un OdM par type pour le même devis */}
      <div className="odm-type-sections" role="tablist" aria-label="Types d'ordres de mission">
        {stats.map(({ type, total, en_cours }) => {
          const meta = TYPE_META[type]
          const active = typeFilter === type
          return (
            <button
              key={type}
              type="button"
              role="tab"
              aria-selected={active}
              className={`odm-type-sections__card${active ? ' is-active' : ''}`}
              style={{ ['--odm-type-color' as string]: meta.color, ['--odm-type-bg' as string]: meta.bg }}
              onClick={() => setTypeFilterAndUrl(active ? '' : type)}
            >
              <div className="odm-type-sections__count">{total}</div>
              <div className="odm-type-sections__label">{meta.label}</div>
              {en_cours > 0 && <div className="odm-type-sections__sub">{en_cours} en cours</div>}
            </button>
          )
        })}
      </div>

      {/* Modal de sélection du BC */}
      {showGenerationModal && !selectedBcForGeneration ? (
        <Modal
          title="Sélectionner le bon de commande"
          size="xl"
          onClose={() => {
            setShowGenerationModal(false)
            setSelectedBcForGeneration(null)
            setBcSearch('')
            setBcClientFilter('')
            setBcSiteFilter('')
          }}
        >
          <div>
            <p className="text-muted" style={{ fontSize: '0.9rem', marginBottom: '1rem' }}>
              Choisissez un bon de commande pour générer les ordres de mission.
            </p>
            <label style={{ display: 'block', marginBottom: '0.75rem' }}>
              <input
                type="search"
                placeholder="Rechercher par dossier, chantier, client ou n° de BC…"
                value={bcSearch}
                onChange={(e) => setBcSearch(e.target.value)}
                autoFocus
                style={{
                  width: '100%',
                  padding: '0.75rem',
                  borderRadius: 6,
                  border: '1px solid #d1d5db',
                  fontSize: '0.95rem',
                }}
              />
            </label>
            <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
              <label style={{ flex: '1 1 14rem' }}>
                Client
                <SearchableSelect
                  options={bcClientOptions}
                  value={bcClientFilter}
                  onChange={(val) => { setBcClientFilter(String(val)); setBcSiteFilter('') }}
                  placeholder="Rechercher un client…"
                  emptyLabel="Tous les clients"
                />
              </label>
              <label style={{ flex: '1 1 14rem' }}>
                Chantier
                <SearchableSelect
                  options={bcSiteOptions}
                  value={bcSiteFilter}
                  onChange={(val) => setBcSiteFilter(String(val))}
                  placeholder="Rechercher un chantier…"
                  emptyLabel="Tous les chantiers"
                />
              </label>
            </div>
            <div className="table-wrap" style={{ flex: '1 1 auto', overflow: 'auto', border: '1px solid #e5e7eb', borderRadius: 8, marginBottom: '1rem' }}>
              <table className="data-table data-table--compact">
                <thead>
                  <tr>
                    <th>N° BC</th>
                    <th>Client</th>
                    <th>Dossier</th>
                    <th>Chantier</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBonsCommande.length === 0 ? (
                    <tr><td colSpan={4} className="text-muted" style={{ padding: '1rem', textAlign: 'center' }}>Aucun bon de commande trouvé</td></tr>
                  ) : null}
                  {filteredBonsCommande.map((bc) => (
                    <tr
                      key={bc.id}
                      tabIndex={0}
                      role="button"
                      aria-selected={selectedBcForGeneration === bc.id}
                      className={selectedBcForGeneration === bc.id ? 'is-selected' : undefined}
                      style={{ cursor: 'pointer', background: selectedBcForGeneration === bc.id ? '#eef2ff' : undefined }}
                      onClick={() => setSelectedBcForGeneration(bc.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedBcForGeneration(bc.id) } }}
                    >
                      <td style={{ fontWeight: 600 }}>{bc.numero}</td>
                      <td>{bc.client?.name ?? `Client #${bc.client_id}`}</td>
                      <td>{bc.dossier?.reference ?? '—'}</td>
                      <td>{bc.dossier?.site?.name ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="crud-actions modal-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!selectedBcForGeneration}
                onClick={() => { /* la sélection d'une ligne suffit à ouvrir la fiche des jalons */ }}
              >
                Sélectionner ce BC
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setShowGenerationModal(false)
                  setSelectedBcForGeneration(null)
                  setBcSearch('')
                }}
              >
                Annuler
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {/* Modal de sélection des jalons */}
      {showGenerationModal && selectedBcForGeneration ? (
        <OdmGenerationModal
          bcId={selectedBcForGeneration}
          onClose={() => {
            setShowGenerationModal(false)
            setSelectedBcForGeneration(null)
            setBcSearch('')
          }}
          onSuccess={() => {
            void qc.invalidateQueries({ queryKey: ['ordres-mission'] })
            void qc.invalidateQueries({ queryKey: ['terrain-tasks'] })
          }}
        />
      ) : null}

      {/* Filtres par statut avec compteurs, comme Tâches laboratoire (remarque V6 n° 3). */}
      <section className="card mission-task-list__filters" aria-label="Filtres par statut">
        <button
          type="button"
          className={`mission-task-list__filter${statutFilter === '' ? ' is-active' : ''}`}
          aria-pressed={statutFilter === ''}
          onClick={() => setStatutFilter('')}
        >
          Tous <strong>{statutCounts.all}</strong>
        </button>
        {STATUTS.map((value) => (
          <button
            key={value}
            type="button"
            className={`mission-task-list__filter${statutFilter === value ? ' is-active' : ''}`}
            aria-pressed={statutFilter === value}
            onClick={() => setStatutFilter(statutFilter === value ? '' : value)}
          >
            {STATUT_META[value] ?? value} <strong>{statutCounts[value] ?? 0}</strong>
          </button>
        ))}
      </section>

      <ListTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="N° OdM, client, dossier, chantier, BC…"
        extra={
          <>
            <label className="list-table-toolbar__field">
              <span className="filter-label">Type</span>
              <select value={typeFilter} onChange={(e) => setTypeFilterAndUrl(parseOmType(e.target.value || null))}>
                <option value="">Les 3 types</option>
                {TYPE_ORDER.map((v) => <option key={v} value={v}>{TYPE_META[v].label}</option>)}
              </select>
            </label>
            <label className="list-table-toolbar__field">
              <span className="filter-label">Réception</span>
              <select value={receptionFilter} onChange={(e) => setReceptionFilter(e.target.value as typeof receptionFilter)}>
                <option value="">Toutes</option>
                <option value="recus">Jalons réceptionnés</option>
                <option value="transit">En attente de réception</option>
                <option value="partiel">Réception partielle</option>
                <option value="attente">En attente du terrain</option>
              </select>
            </label>
            <Link to="/ordres-mission/planning" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-end' }}>
              📅 Planning
            </Link>
          </>
        }
        listControls={listControls}
        sortOptions={['created_at', { key: 'date', label: 'Date prévue' }, 'numero', 'client', 'statut']}
        clientFilter
        periodFilter
      />

      {isLoading && <p>Chargement…</p>}
      {!isLoading && (
        <div className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th className="data-table__code">Numéro OdM</th>
                  <th>Type</th>
                  <th>Client</th>
                  <th className="data-table__code">Dossier</th>
                  <th>Chantier</th>
                  <th>Statut</th>
                  <th>Réception</th>
                  <th>Date prévue</th>
                  <th>Responsable</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedOrdres.map((om) => {
                  const dossier = ordreMissionDossier(om)
                  const dossierId = ordreMissionDossierId(om)
                  const st = ordreMissionStatutBadgeProps(om.statut)
                  return (
                  <tr key={om.id}>
                    <td className="data-table__code"><Link to={`/ordres-mission/${om.id}`} className="link-inline" style={{ fontWeight: 600 }}>{om.numero}</Link></td>
                    <td><TypeBadge type={om.type} /></td>
                    <td>
                      {om.client_id ? (
                        <Link to={`/clients/${om.client_id}/fiche`} className="link-inline" onClick={(e) => e.stopPropagation()}>
                          {om.client?.name ?? `#${om.client_id}`}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="data-table__code">
                      {dossier && dossierId ? (
                        <Link to={`/dossiers/${dossierId}`} className="link-inline" onClick={(e) => e.stopPropagation()}>
                          <code className="code-badge">{dossier.reference}</code>
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>{om.site?.name ?? dossier?.site?.name ?? <span className="text-muted">—</span>}</td>
                    <td className="data-table__status">
                      {isLab ? (
                        <ClickableStatusBadge
                          variant={st.variant}
                          size="sm"
                          ariaLabel={`Changer le statut de ${om.numero}`}
                          onClick={() => setStatusModalOm({ id: om.id, numero: om.numero, statut: om.statut })}
                        >
                          {st.label}
                        </ClickableStatusBadge>
                      ) : (
                        <StatusBadge variant={st.variant} size="sm">
                          {st.label}
                        </StatusBadge>
                      )}
                    </td>
                    <td><ReceptionCell om={om} /></td>
                    <td>{om.date_prevue ? formatAppDate(om.date_prevue) : '—'}</td>
                    <td>{om.responsable?.name ?? '—'}</td>
                    <td>
                      <div className="crud-actions">
                        <Link to={`/ordres-mission/${om.id}`} className="btn btn-secondary btn-sm">Ouvrir</Link>
                        {canManageValidation(user) ? (
                          <button type="button" className="btn btn-secondary btn-sm btn-danger-outline"
                            onClick={() => { if (window.confirm(`Supprimer ${om.numero} ?`)) deleteMut.mutate(om.id) }}>
                            Supprimer
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )})}
              </tbody>
            </table>
          </div>
          {displayedOrdres.length === 0 && <p style={{ padding: '1rem' }} className="text-muted">Aucun ordre de mission.</p>}
        </div>
      )}

      {statusModalOm !== null ? (
        <StatusChangeModal
          title={`Statut — ${statusModalOm.numero}`}
          initialValue={statusModalOm.statut}
          options={statusOptions}
          isPending={updateStatutMut.isPending}
          error={updateStatutMut.isError ? (updateStatutMut.error as Error).message : null}
          onClose={() => setStatusModalOm(null)}
          onSave={(statut) =>
            updateStatutMut.mutate({ id: statusModalOm.id, statut: statut as OrdreMission['statut'] })
          }
        />
      ) : null}
    </ModuleEntityShell>
  )
}
