import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clientsApi, operationsApi, rapportBCApi, type OperationRow } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { STATUS_VARIANT_COLORS } from '../../lib/statusVariantColors'
import { formatAppDate } from '../../lib/appLocale'

type Etat = OperationRow['etat']

const TABS: Array<{ key: Etat; label: string; variant: keyof typeof STATUS_VARIANT_COLORS }> = [
  { key: 'execute', label: 'Exécuté', variant: 'success' },
  { key: 'en_cours', label: 'En cours', variant: 'warning' },
  { key: 'cloture', label: 'Clôturé', variant: 'neutral' },
]

/**
 * Fenêtre « Opérations » (Planification, remarques V8) : suivi des jalons planifiés.
 * Exécuté = toutes les tâches du jalon validées ; En cours = le reste ; Clôturé = livré au client (BLC).
 */
export default function OperationsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Etat>('execute')
  const [clientId, setClientId] = useState<number | ''>('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [actionError, setActionError] = useState('')

  const { data: clients = [] } = useQuery({ queryKey: ['clients-light'], queryFn: () => clientsApi.options() })
  const { data, isLoading, error } = useQuery({
    queryKey: ['operations', clientId, dateFrom, dateTo, search],
    queryFn: () => operationsApi.list({ client_id: clientId || null, date_from: dateFrom, date_to: dateTo, search }),
  })

  const rows = useMemo(() => (data?.data ?? []).filter((r) => r.etat === tab), [data, tab])
  const selectedRows = useMemo(() => (data?.data ?? []).filter((r) => selected.has(r.key)), [data, selected])

  const toBlc = useMutation({
    mutationFn: () => operationsApi.transformerEnBlc([...selected]),
    onSuccess: async (bl) => {
      setSelected(new Set())
      await queryClient.invalidateQueries({ queryKey: ['operations'] })
      navigate(`/bons-livraison/${bl.id}`)
    },
    onError: (e) => setActionError((e as Error).message),
  })

  const toggle = (row: OperationRow) => {
    setActionError('')
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(row.key)) next.delete(row.key)
      else next.add(row.key)
      return next
    })
  }

  const transformer = () => {
    const bcs = new Set(selectedRows.map((r) => r.bon_commande.id))
    if (bcs.size > 1) {
      setActionError('Les jalons sélectionnés doivent appartenir au même bon de commande.')
      return
    }
    const blocked = selectedRows.filter((r) => !r.blc_ready)
    if (blocked.length) {
      setActionError(blocked.map((r) => `« ${r.jalon.label} » : ${r.blc_blockers.join(', ')}`).join(' — '))
      return
    }
    toBlc.mutate()
  }

  // Rapport final = page de garde + rapport joint, fusionnés à la volée (remarque V9 n° 2).
  const download = (row: OperationRow) => {
    const r = row.rapport
    if (!r?.download_version_id) return
    void rapportBCApi.openFile(rapportBCApi.finalPdfPath(r.id), `Rapport-${(r.reference_rapport ?? r.numero).replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf`)
  }
  const pageGarde = (row: OperationRow) => {
    if (!row.rapport) return
    void rapportBCApi.openFile(`/rapport-bc/${row.rapport.id}/page-garde`, 'page-de-garde.pdf', 'print')
  }

  // Remarque V10 n° 5 : téléchargements disponibles dès « À référencer » / « Préliminaire » (onglet En cours).
  const showActions = true

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Planification' }, { label: 'Opérations' }]}
      moduleBarLabel="Planification"
      title="Opérations"
      subtitle="Suivi des jalons planifiés : rapports, pages de garde et bons de livraison client."
    >
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'minmax(220px, 2fr) 1fr 1fr minmax(200px, 2fr)' }}>
          <label className="form-group">Client
            <SearchableSelect
              options={clients.map((c) => ({ id: c.id, label: c.name }))}
              value={clientId === '' ? '' : String(clientId)}
              onChange={(v) => { setClientId(v ? Number(v) : ''); setSelected(new Set()) }}
              placeholder="Tous les clients"
              emptyLabel="Tous les clients"
            />
          </label>
          <label className="form-group">Date du
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </label>
          <label className="form-group">Date au
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </label>
          <label className="form-group">Recherche
            <input type="search" value={search} placeholder="Chantier, PV, réf. labo, réf. rapport…" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
      </section>

      <div className="mission-task-list__filters" role="group" aria-label="Filtrer par état">
        {TABS.map((t) => {
          const c = STATUS_VARIANT_COLORS[t.variant]
          const active = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={active}
              style={{ borderColor: c.color, background: active ? c.color : c.bg, color: active ? '#fff' : c.color }}
              onClick={() => { setTab(t.key); setSelected(new Set()); setActionError('') }}
            >
              {t.label} <strong>{data?.counts?.[t.key] ?? 0}</strong>
            </button>
          )
        })}
      </div>

      {tab === 'execute' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '0.75rem 0', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" disabled={selected.size === 0 || toBlc.isPending} onClick={transformer}>
            {toBlc.isPending ? 'Création…' : `Transformer en BLC${selected.size ? ` (${selected.size})` : ''}`}
          </button>
          <span className="muted" style={{ fontSize: '0.85rem' }}>
            Sélectionnez un ou plusieurs jalons d’un même bon de commande : tâches validées, référence générée et rapport joint.
          </span>
        </div>
      ) : null}
      {actionError ? <p className="error">{actionError}</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}

      {isLoading ? <p className="muted">Chargement…</p> : rows.length === 0 ? (
        <p className="muted">Aucun jalon dans cet onglet pour ces critères.</p>
      ) : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {tab === 'execute' ? <th aria-label="Sélection" /> : null}
                  <th>Client</th>
                  <th>Chantier</th>
                  <th>Jalon</th>
                  <th>N° PV</th>
                  <th>Réf. labo</th>
                  <th>Réf. rapport</th>
                  {tab === 'cloture' ? <th>Réf. BLC</th> : null}
                  {tab === 'en_cours' ? <th>Avancement</th> : null}
                  <th>BC</th>
                  <th>Date</th>
                  {showActions ? <th className="data-table__actions">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    {tab === 'execute' ? (
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.has(row.key)}
                          onChange={() => toggle(row)}
                          aria-label={`Sélectionner ${row.jalon.label}`}
                          title={row.blc_ready ? '' : row.blc_blockers.join(', ')}
                        />
                      </td>
                    ) : null}
                    <td>{row.client?.name ?? '—'}</td>
                    <td>{row.chantier?.name ?? '—'}</td>
                    <td>
                      {row.jalon.label}
                      {row.quantite ? <span className="text-muted"> · {row.quantite}{row.unite ? ` ${row.unite}` : ''}</span> : null}
                    </td>
                    <td>{row.numero_pv ?? '—'}</td>
                    <td>{row.reference_labo ?? '—'}</td>
                    <td>
                      {row.rapport ? (
                        <button type="button" className="btn-link" onClick={() => navigate(`/rapport-bc/${row.rapport!.id}`)}>
                          {row.reference_rapport ?? (row.rapport.statut === 'referencement' ? 'À référencer' : row.rapport.numero)}
                        </button>
                      ) : <span className="text-muted">—</span>}
                      {tab === 'execute' && !row.blc_ready ? (
                        <div className="error" style={{ fontSize: '0.72rem' }}>{row.blc_blockers.join(', ')}</div>
                      ) : null}
                    </td>
                    {tab === 'cloture' ? (
                      <td>
                        {row.bon_livraison ? (
                          <button type="button" className="btn-link" onClick={() => navigate(`/bons-livraison/${row.bon_livraison!.id}`)}>{row.bon_livraison.numero}</button>
                        ) : '—'}
                      </td>
                    ) : null}
                    {tab === 'en_cours' ? <td>{row.taches_validees}/{row.taches_total} tâches validées</td> : null}
                    <td>
                      {row.bon_commande.numero}
                      {(row.ordres_mission ?? []).length ? (
                        <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                          {(row.ordres_mission ?? []).map((o) => o.numero).filter(Boolean).join(', ')}
                        </div>
                      ) : null}
                    </td>
                    <td>{row.date ? formatAppDate(row.date) : '—'}</td>
                    {showActions ? (
                      <td className="data-table__actions">
                        <div className="crud-actions">
                          <button type="button" className="btn btn-secondary btn-sm" disabled={!row.rapport?.download_version_id} title={row.rapport && !row.rapport.download_version_id ? 'Aucun rapport joint : déposez le rapport (PDF) sur la fiche du rapport.' : undefined} onClick={() => download(row)}>
                            Télécharger le rapport
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={!row.rapport} onClick={() => pageGarde(row)}>
                            Imprimer la page de garde
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </ModuleEntityShell>
  )
}
