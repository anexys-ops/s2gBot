/**
 * Mesures mobiles — consultation dans le back office des formulaires de mesure
 * saisis sur l'application mobile (par commande ou par chantier).
 */
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { mobileMeasureSubmissionsApi, type MobileMeasureSubmissionRow } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'

function formatValue(row: MobileMeasureSubmissionRow['values'][number]): string {
  const v = row.value
  if (v === null || v === undefined || v === '') return '—'
  const text = typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : String(v)
  return row.unit ? `${text} ${row.unit}` : text
}

export default function MobileMeasuresPage() {
  const [kind, setKind] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)

  const { data, isLoading, error } = useQuery({
    queryKey: ['mobile-measure-submissions', kind, from, to, page],
    queryFn: () => mobileMeasureSubmissionsApi.list({ kind, from, to, page, per_page: 25 }),
    placeholderData: keepPreviousData,
  })
  const rows = data?.data ?? []

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Terrain' }, { label: 'Mesures mobiles' }]}
      moduleBarLabel="Terrain — Mesures mobiles"
      title="Mesures saisies sur mobile"
      subtitle={data ? `${data.total} saisie${data.total > 1 ? 's' : ''}` : undefined}
    >
      <div className="card" style={{ padding: '0.75rem 1rem', display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'end', marginBottom: '1rem' }}>
        <label style={{ display: 'grid', gap: 4 }}>Dossier
          <select value={kind} onChange={(e) => { setKind(e.target.value); setPage(1) }}>
            <option value="">Commandes et chantiers</option>
            <option value="order">Commandes</option>
            <option value="site">Chantiers</option>
          </select>
        </label>
        <label style={{ display: 'grid', gap: 4 }}>Du
          <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} />
        </label>
        <label style={{ display: 'grid', gap: 4 }}>Au
          <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} />
        </label>
      </div>

      {isLoading ? <p className="text-muted">Chargement…</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {!isLoading && rows.length === 0 ? (
        <div className="card" style={{ padding: '1.5rem' }}>
          <p className="text-muted">Aucune mesure saisie sur l’application mobile pour ces critères.</p>
        </div>
      ) : null}

      <div style={{ display: 'grid', gap: '0.75rem' }}>
        {rows.map((s) => (
          <article key={s.id} className="card" style={{ padding: '0.9rem 1rem' }}>
            <header style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
              <div>
                <strong>{s.form_name}</strong>
                <div className="text-muted" style={{ fontSize: '0.85rem' }}>
                  {s.dossier_kind === 'order' ? 'Commande' : 'Chantier'} : {s.dossier_label}
                </div>
              </div>
              <div className="text-muted" style={{ fontSize: '0.85rem', textAlign: 'right' }}>
                {s.submitted_at ? formatAppDate(s.submitted_at) : '—'}
                {s.user ? <> · {s.user.name}</> : null}
                {s.photos_count > 0 ? <div>{s.photos_count} photo{s.photos_count > 1 ? 's' : ''} sur ce dossier</div> : null}
              </div>
            </header>
            <table className="data-table">
              <tbody>
                {s.values.map((v) => (
                  <tr key={v.key}>
                    <th style={{ width: '40%', textAlign: 'left' }}>{v.label}</th>
                    <td>{formatValue(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        ))}
      </div>

      {data && data.last_page > 1 ? (
        <div className="crud-actions" style={{ marginTop: '1rem', justifyContent: 'center' }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Précédent</button>
          <span className="text-muted">Page {data.current_page} / {data.last_page}</span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={page >= data.last_page} onClick={() => setPage((p) => p + 1)}>Suivant →</button>
        </div>
      ) : null}
    </ModuleEntityShell>
  )
}
