import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { proctorApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { formatAppDate } from '../../lib/appLocale'

const fr = (n: number | null, d: number) => (n === null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }))

/** Essai Proctor — liste des essais : chaque PV se traite seul, de la signalétique au rapport. */
export default function ProctorListPage() {
  const qc = useQueryClient()
  const [client, setClient] = useState('')
  const [norme, setNorme] = useState('')
  const [type, setType] = useState('')
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [numero, setNumero] = useState('')
  const { data: options } = useQuery({ queryKey: ['proctor', 'options'], queryFn: proctorApi.options })
  const { data, isLoading, error } = useQuery({
    queryKey: ['proctor', 'pvs', norme, type, du, au, numero],
    queryFn: () => proctorApi.pvs({ norme, type_proctor: type, du, au, numero }),
  })
  const all = useMemo(() => data?.data ?? [], [data])
  const clients = useMemo(() => {
    const map = new Map<number, string>()
    all.forEach((p) => { if (p.client) map.set(p.client.id, p.client.name) })
    return [...map.entries()].map(([id, label]) => ({ id: String(id), label })).sort((a, b) => a.label.localeCompare(b.label))
  }, [all])
  const rows = all.filter((p) => !client || String(p.client?.id) === client)
  const remove = useMutation({ mutationFn: (id: number) => proctorApi.supprimer(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['proctor'] }) })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Essai Proctor' }]}
      moduleBarLabel="Laboratoire — Essai Proctor"
      title="Essais Proctor"
      subtitle="Proctor normal et Proctor modifié, selon NF P 94-093 ou EN 13286-2. L’optimum de chaque essai est repris par l’essai de compactage."
      actions={<Link to="/proctor/nouveau" className="btn btn-primary btn-sm">Nouvel essai</Link>}
    >
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <label className="form-group">Client<SearchableSelect options={clients} value={client} onChange={(v) => setClient(v ? String(v) : '')} placeholder="Tous les clients" emptyLabel="Tous les clients" /></label>
          <label className="form-group">Norme<select value={norme} onChange={(e) => setNorme(e.target.value)}><option value="">Toutes les normes</option>{(options?.normes ?? []).map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}</select></label>
          <label className="form-group">Type<select value={type} onChange={(e) => setType(e.target.value)}><option value="">Normal et modifié</option>{(options?.types ?? []).map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}</select></label>
          <label className="form-group">Prélèvement du<input type="date" value={du} onChange={(e) => setDu(e.target.value)} /></label>
          <label className="form-group">au<input type="date" value={au} onChange={(e) => setAu(e.target.value)} /></label>
          <label className="form-group">Référence ou lieu<input type="search" value={numero} placeholder="296/PR/2026" onChange={(e) => setNumero(e.target.value)} /></label>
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
                  <th>Réf. labo</th><th>Norme</th><th>Type</th><th>Client</th><th>Chantier</th><th>Lieu de prélèvement</th><th>Prélèvement</th><th>Essai</th>
                  <th className="data-table__num">Échantillons</th><th className="data-table__num">ρd max (Mg/m³)</th><th className="data-table__num">W opt. (%)</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={12} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun essai Proctor pour ces critères.</td></tr>
                ) : rows.map((p) => (
                  <tr key={p.id}>
                    <td><Link to={`/proctor/${p.id}`} className="code-badge">{p.reference_labo ?? `n° ${p.id}`}</Link></td>
                    <td>{p.norme_label}</td>
                    <td>{p.type_proctor_label}</td>
                    <td>{p.client?.name ?? '—'}</td>
                    <td>{p.chantier?.name ?? '—'}</td>
                    <td>{p.lieu_prelevement ?? '—'}</td>
                    <td>{p.date_prelevement ? formatAppDate(p.date_prelevement) : '—'}</td>
                    <td>{p.date_essai ? formatAppDate(p.date_essai) : '—'}</td>
                    <td className="data-table__num">{p.nombre_echantillons}</td>
                    <td className="data-table__num">{fr(p.masse_volumique_seche_max, 2)}</td>
                    <td className="data-table__num">{fr(p.teneur_eau_optimale, 1)}</td>
                    <td className="data-table__actions">
                      <Link to={`/proctor/${p.id}`} className="btn btn-secondary btn-sm">Ouvrir</Link>
                      <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => { if (window.confirm(`Supprimer l’essai Proctor ${p.reference_labo ?? p.id} et ses pesées ?`)) remove.mutate(p.id) }}>Supprimer</button>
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
