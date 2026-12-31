import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { compactageApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { formatAppDate } from '../../lib/appLocale'
import CompactageTabs from './CompactageTabs'

const fr = (n: number | null, d: number) => (n === null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }))

/** Essai de compactage — liste des PV : saisie, Proctor de référence et avancement de chaque PV. */
export default function CompactageListPage() {
  const qc = useQueryClient()
  const [client, setClient] = useState('')
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [numero, setNumero] = useState('')
  const { data, isLoading, error } = useQuery({ queryKey: ['compactage', 'pvs', du, au, numero], queryFn: () => compactageApi.pvs({ du, au, numero }) })
  const all = useMemo(() => data?.data ?? [], [data])
  const clients = useMemo(() => {
    const map = new Map<number, string>()
    all.forEach((p) => { if (p.client) map.set(p.client.id, p.client.name) })
    return [...map.entries()].map(([id, label]) => ({ id: String(id), label })).sort((a, b) => a.label.localeCompare(b.label))
  }, [all])
  const rows = all.filter((p) => !client || String(p.client?.id) === client)
  const remove = useMutation({ mutationFn: (id: number) => compactageApi.supprimer(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['compactage'] }) })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Essai de compactage' }]}
      moduleBarLabel="Laboratoire — Essai de compactage"
      title="PV de compactage"
      subtitle="Chaque PV s’appuie sur un essai Proctor de référence. Dès que tous ses points sont calculés, il devient un rapport et suit le circuit de validation."
      actions={<Link to="/compactage/pvs/nouveau" className="btn btn-primary btn-sm">Nouveau PV</Link>}
    >
      <CompactageTabs />
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <label className="form-group">Client<SearchableSelect options={clients} value={client} onChange={(v) => setClient(v ? String(v) : '')} placeholder="Tous les clients" emptyLabel="Tous les clients" /></label>
          <label className="form-group">Prélèvement du<input type="date" value={du} onChange={(e) => setDu(e.target.value)} /></label>
          <label className="form-group">au<input type="date" value={au} onChange={(e) => setAu(e.target.value)} /></label>
          <label className="form-group">N° PV ou référence<input type="search" value={numero} placeholder="0150475, 257/PR/2026" onChange={(e) => setNumero(e.target.value)} /></label>
        </div>
      </section>
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {remove.error ? <p className="error">{(remove.error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>N° PV</th><th>Réf. labo</th><th>Prélèvement</th><th>Client</th><th>Chantier</th><th>Situation</th><th>Proctor de référence</th>
                  <th className="data-table__num">ρd max (Mg/m³)</th><th className="data-table__num">Points</th><th>Avancement</th><th>Centre</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={12} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun PV de compactage pour ces critères.</td></tr>
                ) : rows.map((p) => (
                  <tr key={p.id}>
                    <td><Link to={`/compactage/pvs/${p.id}`} className="code-badge">{p.numero_pv}</Link></td>
                    <td>{p.reference_labo ?? '—'}</td>
                    <td>{p.date_prelevement ? formatAppDate(p.date_prelevement) : '—'}</td>
                    <td>{p.client?.name ?? '—'}</td>
                    <td>{p.chantier?.name ?? '—'}</td>
                    <td>{p.situation}</td>
                    <td>{p.proctor.reference ?? '—'}</td>
                    <td className="data-table__num">{fr(p.proctor.masse_volumique, 2)}</td>
                    <td className="data-table__num">{p.nombre_points}</td>
                    <td>{p.statut ? <><span className={`beton-statut${p.cloture ? ' beton-statut--verrou' : ''}`}>{p.statut}</span> {p.statut_label}</> : 'En saisie'}</td>
                    <td>{p.centre?.code ?? '—'}</td>
                    <td className="data-table__actions">
                      <Link to={`/compactage/pvs/${p.id}`} className="btn btn-secondary btn-sm">Ouvrir</Link>
                      {!p.cloture ? <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => { if (window.confirm(`Supprimer le PV de compactage ${p.numero_pv} et ses points ?`)) remove.mutate(p.id) }}>Supprimer</button> : null}
                    </td>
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
