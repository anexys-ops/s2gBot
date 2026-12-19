import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { betonApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'
import BetonFiltres, { FILTRES_VIDES } from './BetonFiltres'
import { fmtNombre } from './BetonCharts'

/** Contrôle de béton — fenêtre « Rapports » : un rapport par PV et par âge, dès que la série est validée. */
export default function BetonRapportsPage() {
  const [f, setF] = useState(FILTRES_VIDES)
  const [statut, setStatut] = useState('')
  const { data, isLoading, error } = useQuery({ queryKey: ['beton', 'rapports', f, statut], queryFn: () => betonApi.rapports({ ...f, statut }) })
  const rows = data?.data ?? []

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Rapports béton"
      subtitle="Un rapport par PV et par âge, créé dès que toutes les éprouvettes de cet âge sont validées : résultats, commentaire, courbes et tableaux."
    >
      <BetonTabs />
      <BetonFiltres value={f} onChange={setF} champs={['client_id', 'site_id', 'type_essai', 'du', 'au', 'numero']} />
      <div className="crud-actions" style={{ marginBottom: '0.75rem' }}>
        {[['', 'Tous'], ['a_emettre', 'À émettre'], ['emis', 'Émis']].map(([v, label]) => (
          <button key={v} type="button" className={`beton-type${statut === v ? ' beton-type--active' : ''}`} onClick={() => setStatut(v)}>{label}</button>
        ))}
      </div>
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>Référence</th><th>Type</th><th>Client</th><th>Chantier</th><th>Lieu de coulage</th><th>Classe</th>
                  <th>Coulage</th><th className="data-table__num">Moyenne (MPa)</th><th>Commentaire</th><th>État</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={11} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun rapport : ils apparaissent ici après validation des écrasements.</td></tr>
                ) : rows.map((r) => (
                  <tr key={r.id}>
                    <td><Link to={`/beton/rapports/${r.id}`} className="code-badge">{r.reference}</Link></td>
                    <td>{r.type_essai_label}</td>
                    <td>{r.client ?? '—'}</td>
                    <td>{r.chantier ?? '—'}</td>
                    <td>{r.lieu || '—'}</td>
                    <td>{r.classe_beton ?? '—'}</td>
                    <td>{r.date_prelevement ? formatAppDate(r.date_prelevement) : '—'}</td>
                    <td className="data-table__num">{fmtNombre(r.resistance_moyenne, r.type_essai === 'fendage' ? 2 : 1)}</td>
                    <td>{r.texte ?? 'À rédiger'}</td>
                    <td>{r.emis ? `Émis le ${r.date_emission ? formatAppDate(r.date_emission) : ''}` : 'À émettre'}</td>
                    <td className="data-table__actions"><Link to={`/beton/rapports/${r.id}`} className="btn btn-secondary btn-sm">Ouvrir</Link></td>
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
