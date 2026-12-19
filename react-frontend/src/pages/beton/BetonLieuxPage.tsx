import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { betonApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'
import BetonFiltres, { FILTRES_VIDES } from './BetonFiltres'

/** Contrôle de béton — fenêtre « Lieu de prélèvement » : tous les PV d'un client / projet avec date, lieu et immeuble. */
export default function BetonLieuxPage() {
  const [f, setF] = useState(FILTRES_VIDES)
  const pret = f.client_id !== ''
  const { data, isLoading, error } = useQuery({ queryKey: ['beton', 'lieux-prelevement', f], queryFn: () => betonApi.lieuxPrelevement(f), enabled: pret })
  const rows = useMemo(() => data?.data ?? [], [data])
  const immeubles = useMemo(() => new Set(rows.map((r) => r.immeuble).filter(Boolean)).size, [rows])
  const lieux = useMemo(() => new Set(rows.map((r) => r.lieu).filter(Boolean)).size, [rows])

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Lieux de prélèvement"
      subtitle="Vue d’ensemble des prélèvements béton d’un projet : où et quand chaque PV a été prélevé."
      actions={<button type="button" className="btn btn-secondary btn-sm no-print" disabled={rows.length === 0} onClick={() => window.print()}>Imprimer</button>}
    >
      <BetonTabs />
      <BetonFiltres value={f} onChange={setF} champs={['client_id', 'site_id', 'du', 'au']} />
      {!pret ? <p className="muted">Choisissez un client, puis un projet, pour afficher ses prélèvements.</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {pret && isLoading ? <p className="muted">Chargement…</p> : null}
      {pret && data ? (
        <>
          <p className="muted" style={{ margin: '0 0 0.5rem' }}>{rows.length} PV · {lieux} lieu(x) · {immeubles} immeuble(s)</p>
          <section className="card card--flush">
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead>
                  <tr><th>Date</th><th>N° PV</th><th>Projet</th><th>Lieu</th><th>Immeuble</th><th>Classe</th><th>Type</th><th className="data-table__num">Éprouvettes</th><th>Résultats</th></tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={9} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun prélèvement pour ce client et ce projet.</td></tr>
                  ) : rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.date_prelevement ? formatAppDate(r.date_prelevement) : '—'}</td>
                      <td><span className="code-badge">{r.numero_pv}</span></td>
                      <td>{r.chantier ?? '—'}</td>
                      <td>{r.lieu ?? '—'}</td>
                      <td>{r.immeuble ?? '—'}</td>
                      <td>{r.classe_beton ?? '—'}</td>
                      <td>{r.type_essai_label}</td>
                      <td className="data-table__num">{r.eprouvettes_validees}/{r.nombre_eprouvettes}</td>
                      <td>{r.resultats || 'En attente d’écrasement'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </ModuleEntityShell>
  )
}
