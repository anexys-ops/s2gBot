import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { betonApi, type BetonTypeEssai } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'
import BetonFiltres, { FILTRES_VIDES } from './BetonFiltres'
import { fmtNombre } from './BetonCharts'

type Volet = BetonTypeEssai | 'cpdt'
type Onglet = 'a_traiter' | 'en_cours' | 'clotures'
const ONGLETS: Array<[Onglet, string, string]> = [
  ['a_traiter', 'Rapports à traiter', 'Aucun rapport à votre niveau de traitement.'],
  ['en_cours', 'En cours', 'Aucun rapport en cours de validation chez d’autres intervenants.'],
  ['clotures', 'Clôturés', 'Aucun rapport clôturé.'],
]
const VOLETS: Array<[Volet, string]> = [
  ['compression', 'Compression'], ['cpdt', 'Compression antidatée (CPDT)'], ['fendage', 'Traction par fendage'], ['flexion', 'Traction par flexion'], ['convenance', 'Convenance'],
]

/** Contrôle de béton — fenêtre « Rapports » : un rapport par PV et par âge, classé par type d'essai et par statut du circuit. */
export default function BetonRapportsPage() {
  const [f, setF] = useState(FILTRES_VIDES)
  const [volet, setVolet] = useState<Volet>('compression')
  const [statut, setStatut] = useState('')
  const [onglet, setOnglet] = useState<Onglet>('a_traiter')
  const type = volet === 'cpdt' ? 'compression' : volet
  const antidate = type === 'compression' ? (volet === 'cpdt' ? '1' : '0') : ''
  const { data, isLoading, error } = useQuery({
    queryKey: ['beton', 'rapports', f, volet, statut, onglet],
    queryFn: () => betonApi.rapports({ ...f, type_essai: type, antidate, statut, onglet }),
  })
  const rows = data?.data ?? []
  const qc = useQueryClient()
  const [coches, setCoches] = useState<number[]>([])
  // Le filtre ne propose que les statuts de l'onglet : ceux que l'utilisateur traite, ou ceux qui attendent d'autres intervenants.
  const statuts: Array<[string, string]> = [['', 'Tous les statuts'], ...(data?.statuts ?? []).map((st): [string, string] => [st.value, `${st.value} — ${st.label}`])]
  const selection = coches.filter((id) => rows.some((r) => r.id === id))
  const toutCoche = rows.length > 0 && selection.length === rows.length
  const changerOnglet = (k: Onglet) => { setOnglet(k); setStatut(''); setCoches([]) }
  useEffect(() => { setCoches([]) }, [volet, statut, f])
  const suivant = useMutation({
    mutationFn: () => betonApi.rapportsSuivant(selection),
    onSuccess: () => { setCoches([]); qc.invalidateQueries({ queryKey: ['beton', 'rapports'] }) },
  })
  const lot = onglet === 'a_traiter'

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Rapports béton"
      subtitle="Un rapport par PV et par âge, créé dès que toutes les éprouvettes de cet âge sont validées. Chaque intervenant traite les rapports arrivés à son niveau du circuit."
    >
      <BetonTabs />
      <div className="mission-task-list__filters" role="tablist" aria-label="Type d’essai">
        {VOLETS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={volet === k} className={`beton-type${volet === k ? ' beton-type--active' : ''}`} onClick={() => setVolet(k)}>{label}</button>
        ))}
      </div>
      <div className="mission-task-list__filters" role="tablist" aria-label="Avancement des rapports" style={{ marginTop: '0.5rem' }}>
        {ONGLETS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={onglet === k} className={`beton-type${onglet === k ? ' beton-type--active' : ''}`} onClick={() => changerOnglet(k)}>{label}</button>
        ))}
      </div>
      <p className="muted" style={{ margin: '0 0 0.6rem', fontSize: '0.85rem' }}>
        {onglet === 'a_traiter' ? 'Rapports aux statuts que vous traitez : vous pouvez les modifier si le statut l’autorise, puis les faire passer au statut suivant.'
          : onglet === 'en_cours' ? 'Rapports en cours de validation à un autre niveau que le vôtre : en consultation seulement.'
            : 'Rapports arrivés à un statut final du circuit.'}
      </p>
      <BetonFiltres value={f} onChange={setF} champs={['client_id', 'site_id', 'du', 'au', 'numero']} />
      {onglet !== 'clotures' && statuts.length > 2 ? (
        <div className="crud-actions" role="group" aria-label="Filtrer par statut" style={{ marginBottom: '0.75rem', flexWrap: 'wrap' }}>
          {statuts.map(([v, label]) => (
            <button key={v} type="button" aria-pressed={statut === v} className={`beton-type${statut === v ? ' beton-type--active' : ''}`} onClick={() => setStatut(v)}>{label}</button>
          ))}
        </div>
      ) : null}
      {lot ? (
        <div className="crud-actions" style={{ marginBottom: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={selection.length === 0 || suivant.isPending} onClick={() => suivant.mutate()}>
            {suivant.isPending ? 'Validation…' : `Passer au statut suivant${selection.length ? ` (${selection.length})` : ''}`}
          </button>
          <span className="muted" style={{ fontSize: '0.85rem' }}>{selection.length === 0 ? 'Cochez les rapports à valider.' : `${selection.length} rapport${selection.length > 1 ? 's' : ''} sélectionné${selection.length > 1 ? 's' : ''}.`}</span>
        </div>
      ) : null}
      {suivant.error ? <p className="error" role="alert">{(suivant.error as Error).message}</p> : null}
      {suivant.data ? (
        <div role="status" style={{ marginBottom: '0.75rem' }}>
          {suivant.data.traites.length > 0 ? <p className="muted" style={{ margin: 0 }}>{suivant.data.traites.length} rapport{suivant.data.traites.length > 1 ? 's passés' : ' passé'} au statut suivant.</p> : null}
          {suivant.data.refus.map((x) => <p key={x.id} className="error" style={{ margin: 0 }}>{x.reference} : {x.message}</p>)}
        </div>
      ) : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  {lot ? (
                    <th style={{ width: '2rem' }}>
                      <input type="checkbox" aria-label="Sélectionner tous les rapports" checked={toutCoche} disabled={rows.length === 0} onChange={() => setCoches(toutCoche ? [] : rows.map((r) => r.id))} />
                    </th>
                  ) : null}
                  <th>Référence</th><th>Statut</th><th>Client</th><th>Chantier</th><th>Lieu de prélèvement</th><th>Classe</th>
                  <th>Prélèvement</th><th className="data-table__num">Moyenne (MPa)</th><th>Commentaire</th><th>Émission</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={lot ? 12 : 11} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>{ONGLETS.find(([k]) => k === onglet)?.[2]}</td></tr>
                ) : rows.map((r) => (
                  <tr key={r.id}>
                    {lot ? (
                      <td>
                        <input type="checkbox" aria-label={`Sélectionner ${r.reference}`} checked={coches.includes(r.id)}
                          onChange={() => setCoches((cur) => (cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id]))} />
                      </td>
                    ) : null}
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
