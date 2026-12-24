import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { betonApi, type BetonTypeEssai } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'
import BetonFiltres, { FILTRES_VIDES } from './BetonFiltres'
import { fmtNombre } from './BetonCharts'

type Volet = BetonTypeEssai | 'cpdt'
const VOLETS: Array<[Volet, string]> = [
  ['compression', 'Compression'], ['cpdt', 'Compression antidatée (CPDT)'], ['fendage', 'Traction par fendage'], ['flexion', 'Traction par flexion'], ['convenance', 'Convenance'],
]

/** Contrôle de béton — fenêtre « Rapports » : un rapport par PV et par âge, classé par type d'essai et par statut du circuit. */
export default function BetonRapportsPage() {
  const [f, setF] = useState(FILTRES_VIDES)
  const [volet, setVolet] = useState<Volet>('compression')
  const [statut, setStatut] = useState('')
  const type = volet === 'cpdt' ? 'compression' : volet
  const antidate = type === 'compression' ? (volet === 'cpdt' ? '1' : '0') : ''
  const { data, isLoading, error } = useQuery({
    queryKey: ['beton', 'rapports', f, volet, statut],
    queryFn: () => betonApi.rapports({ ...f, type_essai: type, antidate, statut }),
  })
  const rows = data?.data ?? []
  const { data: options } = useQuery({ queryKey: ['beton', 'options'], queryFn: betonApi.options })
  const statuts: Array<[string, string]> = [['', 'Tous les statuts'], ...(options?.statuts_rapport ?? []).map((st): [string, string] => [st.value, `${st.value} — ${st.label}`])]

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Rapports béton"
      subtitle="Un rapport par PV et par âge, créé dès que toutes les éprouvettes de cet âge sont validées. Il suit le circuit de validation paramétré avant impression."
    >
      <BetonTabs />
      <div className="mission-task-list__filters" role="tablist" aria-label="Type d’essai">
        {VOLETS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={volet === k} className={`beton-type${volet === k ? ' beton-type--active' : ''}`} onClick={() => setVolet(k)}>{label}</button>
        ))}
      </div>
      <BetonFiltres value={f} onChange={setF} champs={['client_id', 'site_id', 'du', 'au', 'numero']} />
      <div className="crud-actions" style={{ marginBottom: '0.75rem', flexWrap: 'wrap' }}>
        {statuts.map(([v, label]) => (
          <button key={v} type="button" aria-pressed={statut === v} className={`beton-type${statut === v ? ' beton-type--active' : ''}`} onClick={() => setStatut(v)}>{label}</button>
        ))}
      </div>
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>Référence</th><th>Statut</th><th>Client</th><th>Chantier</th><th>Lieu de prélèvement</th><th>Classe</th>
                  <th>Prélèvement</th><th className="data-table__num">Moyenne (MPa)</th><th>Commentaire</th><th>Émission</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={11} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun rapport de ce type : ils apparaissent ici après validation des écrasements.</td></tr>
                ) : rows.map((r) => (
                  <tr key={r.id}>
                    <td><Link to={`/beton/rapports/${r.id}`} className="code-badge">{r.reference}</Link></td>
                    <td><span className={`beton-statut${r.emis ? ' beton-statut--verrou' : ''}`}>{r.statut}</span> {r.statut_label}</td>
                    <td>{r.client ?? '—'}</td>
                    <td>{r.chantier ?? '—'}</td>
                    <td>{r.lieu || '—'}</td>
                    <td>{r.classe_beton ?? '—'}</td>
                    <td>{r.date_prelevement ? formatAppDate(r.date_prelevement) : '—'}</td>
                    <td className="data-table__num">{fmtNombre(r.resistance_moyenne, r.type_essai === 'fendage' ? 2 : 1)}</td>
                    <td className="beton-commentaire-cell">{r.texte ?? 'À rédiger'}</td>
                    <td>{r.date_emission ? formatAppDate(r.date_emission) : '—'}</td>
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
