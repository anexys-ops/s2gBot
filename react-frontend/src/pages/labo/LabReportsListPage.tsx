import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labReportsApi, type LabReport } from '../../api/client'
import ListTableToolbar, { PaginationBar } from '../../components/ListTableToolbar'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import StatusBadge, { labReportStatutBadgeProps } from '../../components/ds/StatusBadge'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useListControls } from '../../hooks/useListControls'
import { formatAppDate } from '../../lib/appLocale'
import LaboEssayFormsTab from './LaboEssayFormsTab'

const STATUSES: LabReport['status'][] = ['brouillon', 'en_validation', 'valide', 'signe', 'emis']

export default function LabReportsListPage() {
  const [tab, setTab] = useState<'rapports' | 'formulaires'>('rapports')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const debouncedSearch = useDebouncedValue(search, 300)
  const listControls = useListControls('lab-reports', () => setPage(1))
  const navigate = useNavigate()
  const qc = useQueryClient()

  const { data: paginator, isLoading } = useQuery({
    queryKey: ['lab-reports', statusFilter, debouncedSearch, listControls.params, page],
    queryFn: () =>
      labReportsApi.list({ status: statusFilter || undefined, search: debouncedSearch, page, per_page: 25, ...listControls.params }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
  const reports = paginator?.data ?? []
  const total = paginator?.total ?? reports.length

  const createMut = useMutation({
    mutationFn: () => labReportsApi.create({ title: 'Nouveau rapport d\'essais' }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['lab-reports'] })
      navigate(`/labo/rapports/${created.id}`)
    },
  })

  return (
    <ModuleEntityShell
      breadcrumbs={[
        { label: 'Accueil', to: '/' },
        { label: 'Laboratoire', to: '/labo' },
        { label: 'Rapports d\'essais' },
      ]}
      moduleBarLabel="Laboratoire — Rapports"
      title="Rapports d'essais"
      subtitle={tab === 'rapports' ? `${total} rapport${total !== 1 ? 's' : ''}` : undefined}
      actions={
        tab === 'rapports' ? (
          <button type="button" className="btn btn-primary btn-sm" disabled={createMut.isPending} onClick={() => createMut.mutate()}>
            {createMut.isPending ? 'Création…' : '+ Nouveau rapport'}
          </button>
        ) : undefined
      }
    >
      <div className="mission-task-list__filters" role="tablist" aria-label="Rapports et formulaires">
        <button type="button" role="tab" aria-selected={tab === 'rapports'} className={`mission-task-list__filter${tab === 'rapports' ? ' is-active' : ''}`} onClick={() => setTab('rapports')}>Rapports</button>
        <button type="button" role="tab" aria-selected={tab === 'formulaires'} className={`mission-task-list__filter${tab === 'formulaires' ? ' is-active' : ''}`} onClick={() => setTab('formulaires')}>Formulaires d'essai</button>
      </div>

      {tab === 'formulaires' ? <LaboEssayFormsTab /> : <>
        <ListTableToolbar
          searchValue={search}
          onSearchChange={(v) => { setSearch(v); setPage(1) }}
          searchPlaceholder="Numéro, titre, BC ou client…"
          statusValue={statusFilter}
          onStatusChange={(v) => { setStatusFilter(v); setPage(1) }}
          statusOptions={STATUSES.map((k) => ({ value: k, label: labReportStatutBadgeProps(k).label }))}
          listControls={listControls}
          sortOptions={['created_at', 'numero', 'statut']}
          periodFilter
        />

        {isLoading ? <p className="text-muted">Chargement…</p> : null}

        {!isLoading && reports.length === 0 ? (
          <section className="card">
            <p className="text-muted" style={{ marginTop: 0 }}>Aucun rapport d'essais pour ces critères.</p>
            <button type="button" className="btn btn-primary btn-sm" disabled={createMut.isPending} onClick={() => createMut.mutate()}>
              + Nouveau rapport
            </button>
          </section>
        ) : null}

        {reports.length > 0 ? (
          <section className="card card--flush">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Titre</th>
                    <th>Statut</th>
                    <th>BC / client</th>
                    <th>Technicien</th>
                    <th>Créé le</th>
                    <th className="data-table__actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => {
                    const st = labReportStatutBadgeProps(r.status)
                    return (
                      <tr key={r.id} className="table-row-link" onClick={() => navigate(`/labo/rapports/${r.id}`)}>
                        <td className="data-table__code">
                          <Link to={`/labo/rapports/${r.id}`} className="link-inline" onClick={(e) => e.stopPropagation()}>{r.number}</Link>
                        </td>
                        <td>{r.title}</td>
                        <td><StatusBadge variant={st.variant} size="sm">{st.label}</StatusBadge></td>
                        <td>{[r.bc?.numero, r.client?.name].filter(Boolean).join(' · ') || '—'}</td>
                        <td>{r.technician?.name ?? '—'}</td>
                        <td>{formatAppDate(r.created_at)}</td>
                        <td className="data-table__actions" onClick={(e) => e.stopPropagation()}>
                          <Link to={`/labo/rapports/${r.id}`} className="btn btn-secondary btn-sm">Ouvrir</Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <PaginationBar page={paginator?.current_page ?? page} lastPage={paginator?.last_page ?? 1} onPage={setPage} perPage={listControls.perPage} onPerPage={listControls.setPerPage} total={paginator?.total} />
      </>}
    </ModuleEntityShell>
  )
}
