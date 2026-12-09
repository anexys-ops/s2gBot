import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { nonConformitiesApi } from '../../api/client'
import { useAuth } from '../../contexts/AuthContext'
import Modal from '../../components/Modal'
import ListTableToolbar from '../../components/ListTableToolbar'
import StatusBadge, { nonConformitySeverityBadgeProps, nonConformityStatutBadgeProps } from '../../components/ds/StatusBadge'
import { formatAppDate } from '../../lib/appLocale'

const SEVERITY_KEYS = ['minor', 'major', 'critical'] as const
const STATUS_KEYS = ['open', 'analyzing', 'action', 'closed'] as const

export default function NonConformitiesPage() {
  const { user } = useAuth()
  const isLab = user?.role === 'lab_admin' || user?.role === 'lab_technician'
  const queryClient = useQueryClient()
  const [status, setStatus] = useState('')
  const [severity, setSeverity] = useState('')
  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState({
    description: '',
    severity: 'minor' as string,
    status: 'open' as string,
  })

  const listParams = useMemo(() => {
    const p: { status?: string; severity?: string } = {}
    if (status) p.status = status
    if (severity) p.severity = severity
    return p
  }, [status, severity])

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['non-conformities', listParams],
    queryFn: () => nonConformitiesApi.list(listParams),
    enabled: isLab,
  })

  const { data: stats } = useQuery({
    queryKey: ['non-conformities-stats'],
    queryFn: () => nonConformitiesApi.stats(),
    enabled: isLab,
  })

  const shownRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) => `${r.reference ?? ''} ${r.description ?? ''}`.toLowerCase().includes(q))
  }, [rows, search])

  const createMutation = useMutation({
    mutationFn: () => {
      if (!user?.id) throw new Error('Utilisateur manquant')
      return nonConformitiesApi.create({
        detected_at: new Date().toISOString(),
        detected_by: user.id,
        sample_id: null,
        equipment_id: null,
        order_id: null,
        severity: form.severity,
        description: form.description.trim(),
        status: form.status,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['non-conformities'] })
      queryClient.invalidateQueries({ queryKey: ['non-conformities-stats'] })
      setCreateOpen(false)
      setForm({ description: '', severity: 'minor', status: 'open' })
    },
  })

  if (!isLab) {
    return <Navigate to="/" replace />
  }

  return (
    <div className="design-card">
      {stats && (
        <div
          className="design-card__toolbar"
          style={{ display: 'flex', marginBottom: 16, gap: '0.5rem 1.25rem', flexWrap: 'wrap' }}
        >
          <span>
            <strong>NC ouvertes</strong> : {stats.open}
          </span>
          <span>
            <strong>Clôturées</strong> : {stats.closed}
          </span>
          {stats.avg_resolution_days != null && (
            <span>
              <strong>Délai moyen (j.)</strong> : {stats.avg_resolution_days}
            </span>
          )}
        </div>
      )}

      <ListTableToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Référence ou description…"
        statusValue={status}
        onStatusChange={setStatus}
        statusOptions={STATUS_KEYS.map((k) => ({ value: k, label: nonConformityStatutBadgeProps(k).label }))}
        extra={
          <label className="list-table-toolbar__field">
            <span className="filter-label">Gravité</span>
            <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="">Toutes</option>
              {SEVERITY_KEYS.map((k) => <option key={k} value={k}>{nonConformitySeverityBadgeProps(k).label}</option>)}
            </select>
          </label>
        }
      />
      <div className="crud-actions" style={{ marginBottom: 12 }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
          + Nouvelle non-conformité
        </button>
      </div>

      {isLoading && <p className="design-card__muted">Chargement…</p>}
      {error && <p className="design-card__error">{(error as Error).message}</p>}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Réf.</th>
              <th>Date</th>
              <th>Gravité</th>
              <th>Statut</th>
              <th>Description</th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((r) => (
              <tr key={r.id}>
                <td className="data-table__code">
                  <Link to={`/back-office/non-conformites/${r.id}`} className="link-inline">{r.reference}</Link>
                </td>
                <td>{r.detected_at ? formatAppDate(r.detected_at) : '—'}</td>
                <td><StatusBadge size="sm" variant={nonConformitySeverityBadgeProps(r.severity).variant}>{nonConformitySeverityBadgeProps(r.severity).label}</StatusBadge></td>
                <td><StatusBadge size="sm" variant={nonConformityStatutBadgeProps(r.status).variant}>{nonConformityStatutBadgeProps(r.status).label}</StatusBadge></td>
                <td style={{ maxWidth: 360, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {r.description}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {shownRows.length === 0 && !isLoading && <p className="design-card__muted">Aucune non-conformité.</p>}

      {createOpen && (
        <Modal onClose={() => setCreateOpen(false)} title="Nouvelle non-conformité (CAPA)">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate()
          }}
        >
          <label className="design-card__muted" style={{ display: 'block', marginBottom: 8 }}>
            Gravité
            <select
              className="input"
              style={{ width: '100%' }}
              value={form.severity}
              onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}
            >
              {SEVERITY_KEYS.map((k) => <option key={k} value={k}>{nonConformitySeverityBadgeProps(k).label}</option>)}
            </select>
          </label>
          <label className="design-card__muted" style={{ display: 'block', marginBottom: 8 }}>
            Statut initial
            <select
              className="input"
              style={{ width: '100%' }}
              value={form.status}
              onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
            >
              {STATUS_KEYS.filter((k) => k !== 'closed').map((k) => <option key={k} value={k}>{nonConformityStatutBadgeProps(k).label}</option>)}
            </select>
          </label>
          <label className="design-card__muted" style={{ display: 'block', marginBottom: 8 }}>
            Description
            <textarea
              className="input"
              required
              rows={4}
              style={{ width: '100%' }}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </label>
          {createMutation.isError && (
            <p className="design-card__error">{(createMutation.error as Error).message}</p>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="submit" className="btn btn-primary" disabled={createMutation.isPending}>
              Enregistrer
            </button>
            <button type="button" className="btn" onClick={() => setCreateOpen(false)}>
              Annuler
            </button>
          </div>
        </form>
        </Modal>
      )}
    </div>
  )
}
