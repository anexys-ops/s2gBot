/**
 * Mesures mobiles — consultation dans le back office des formulaires de mesure
 * saisis sur l'application mobile (par commande ou par chantier).
 */
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { mobileMeasureSubmissionsApi, type MobileMeasureSubmissionRow } from '../../api/client'
import ListTableToolbar, { PaginationBar } from '../../components/ListTableToolbar'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import StatusBadge from '../../components/ds/StatusBadge'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useListControls } from '../../hooks/useListControls'
import { formatAppDate } from '../../lib/appLocale'

function formatValue(row: MobileMeasureSubmissionRow['values'][number]): string {
  const v = row.value
  if (v === null || v === undefined || v === '') return '—'
  const text = typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : String(v)
  return row.unit ? `${text} ${row.unit}` : text
}

export default function MobileMeasuresPage() {
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(1)
  const debouncedSearch = useDebouncedValue(search, 300)
  const listControls = useListControls('mobile-measures', () => setPage(1))

  const { data, isLoading, error } = useQuery({
    queryKey: ['mobile-measure-submissions', debouncedSearch, kind, listControls.params, page],
    queryFn: () =>
      mobileMeasureSubmissionsApi.list({ search: debouncedSearch, kind, page, per_page: 25, ...listControls.params }),
    placeholderData: keepPreviousData,
  })
  const rows = data?.data ?? []

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Terrain' }, { label: 'Mesures mobiles' }]}
      moduleBarLabel="Terrain — Mesures mobiles"
      title="Mesures saisies sur mobile"
      subtitle={data ? `${data.total} saisie${data.total > 1 ? 's' : ''} — formulaires de mesure envoyés depuis l’application` : undefined}
    >
      <ListTableToolbar
        searchValue={search}
        onSearchChange={(v) => { setSearch(v); setPage(1) }}
        searchPlaceholder="Commande, chantier, client ou technicien…"
        listControls={listControls}
        sortOptions={[{ key: 'created_at', label: 'Date de saisie' }]}
        periodFilter
        extra={
          <label className="list-table-toolbar__field">
            <span className="filter-label">Dossier</span>
            <select value={kind} onChange={(e) => { setKind(e.target.value); setPage(1) }}>
              <option value="">Commandes et chantiers</option>
              <option value="order">Commandes</option>
              <option value="site">Chantiers</option>
            </select>
          </label>
        }
      />

      {isLoading ? <p className="text-muted">Chargement…</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {!isLoading && rows.length === 0 ? (
        <section className="card">
          <p className="text-muted" style={{ margin: 0 }}>Aucune mesure saisie sur l’application mobile pour ces critères.</p>
        </section>
      ) : null}

      <div className="mobile-measures-list">
        {rows.map((s) => (
          <section key={s.id} className="card card--flush" aria-label={`${s.form_name} — ${s.dossier_label}`}>
            <div className="card-section__header">
              <div className="card-section__heading">
                <h2 className="card-section__title">{s.form_name}</h2>
                <span className="card-section__meta">
                  <StatusBadge variant={s.dossier_kind === 'order' ? 'info' : 'primary'} size="sm">
                    {s.dossier_kind === 'order' ? 'Commande' : 'Chantier'}
                  </StatusBadge>{' '}
                  {s.dossier_label}
                </span>
              </div>
              <div className="card-section__meta mobile-measures-list__by">
                {s.submitted_at ? formatAppDate(s.submitted_at) : '—'}
                {s.user ? ` · ${s.user.name}` : ''}
                {s.photos_count > 0 ? ` · ${s.photos_count} photo${s.photos_count > 1 ? 's' : ''}` : ''}
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Mesure</th><th>Valeur</th></tr>
                </thead>
                <tbody>
                  {s.values.map((v) => (
                    <tr key={v.key}>
                      <td>{v.label}</td>
                      <td><strong>{formatValue(v)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>

      <PaginationBar page={data?.current_page ?? page} lastPage={data?.last_page ?? 1} onPage={setPage} perPage={listControls.perPage} onPerPage={listControls.setPerPage} total={data?.total} />
    </ModuleEntityShell>
  )
}
