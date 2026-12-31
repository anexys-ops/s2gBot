import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { compactageApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import CompactageTabs from './CompactageTabs'

type Onglet = 'a_traiter' | 'en_cours' | 'clotures'
const ONGLETS: Array<[Onglet, string, string, string]> = [
  ['a_traiter', 'À traiter', 'Rapports aux statuts que vous traitez : cochez-les pour les faire passer ensemble au statut suivant.', 'Aucun rapport à votre niveau de traitement.'],
  ['en_cours', 'En cours', 'Rapports en attente chez d’autres intervenants : en consultation seulement.', 'Aucun rapport en cours chez d’autres intervenants.'],
  ['clotures', 'Clôturés', 'Rapports arrivés au statut final du circuit.', 'Aucun rapport clôturé.'],
]

/** Essai de compactage — fenêtre « Rapports de compactage » : à traiter, en cours, clôturés, avec validation en lot. */
export default function CompactageRapportsPage() {
  const qc = useQueryClient()
  const [onglet, setOnglet] = useState<Onglet>('a_traiter')
  const [statut, setStatut] = useState('')
  const [numero, setNumero] = useState('')
  const [selection, setSelection] = useState<number[]>([])
  const [bilan, setBilan] = useState<string[]>([])
  const { data, isLoading, error } = useQuery({ queryKey: ['compactage', 'rapports', onglet, statut, numero], queryFn: () => compactageApi.rapports({ onglet, statut, numero }) })
  const rows = data?.data ?? []
  const lot = onglet === 'a_traiter'
  const choisis = selection.filter((id) => rows.some((r) => r.id === id))
  const suivant = useMutation({
    mutationFn: () => compactageApi.suivant(choisis),
    onSuccess: (res) => {
      setBilan([
        ...(res.traites.length ? [`${res.traites.length} rapport(s) passé(s) au statut suivant : ${res.traites.map((t) => `${t.reference} (${t.de} → ${t.vers})`).join(', ')}.`] : []),
        ...res.refus.map((r) => `${r.reference} : ${r.message}`),
      ])
      setSelection([])
      qc.invalidateQueries({ queryKey: ['compactage'] })
    },
  })
  const changer = (o: Onglet) => { setOnglet(o); setStatut(''); setSelection([]); setBilan([]) }
  const basculer = (id: number) => setSelection((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  const info = ONGLETS.find(([k]) => k === onglet)

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Essai de compactage', to: '/compactage/pvs' }, { label: 'Rapports' }]}
      moduleBarLabel="Laboratoire — Essai de compactage"
      title="Rapports de compactage"
      subtitle="Même circuit de validation que le contrôle de béton : chaque intervenant traite les rapports arrivés à son niveau."
      actions={lot ? (
        <button type="button" className="btn btn-primary btn-sm" disabled={suivant.isPending || choisis.length === 0} onClick={() => suivant.mutate()}>
          {suivant.isPending ? 'Validation…' : `Passer au statut suivant${choisis.length ? ` (${choisis.length})` : ''}`}
        </button>
      ) : undefined}
    >
      <CompactageTabs />
      <div className="mission-task-list__filters" role="tablist" aria-label="Avancement des rapports">
        {ONGLETS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={onglet === k} className={`beton-type${onglet === k ? ' beton-type--active' : ''}`} onClick={() => changer(k)}>{label}</button>)}
      </div>
      <p className="muted" style={{ margin: '0 0 0.6rem', fontSize: '0.85rem' }}>{info?.[2]}</p>
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '0.85rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <label className="form-group">Statut
            <select value={statut} onChange={(e) => setStatut(e.target.value)}>
              <option value="">Tous les statuts de l’onglet</option>
              {(data?.statuts ?? []).map((s) => <option key={s.value} value={s.value}>{s.value} — {s.label}</option>)}
            </select>
          </label>
          <label className="form-group">N° PV ou référence<input type="search" value={numero} onChange={(e) => setNumero(e.target.value)} /></label>
        </div>
      </section>
      {bilan.length ? <div className="beton-message" role="status">{bilan.map((l) => <p key={l} style={{ margin: 0 }}>{l}</p>)}</div> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {suivant.error ? <p className="error" role="alert">{(suivant.error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  {lot ? <th><input type="checkbox" aria-label="Tout sélectionner" checked={rows.length > 0 && choisis.length === rows.length} onChange={(e) => setSelection(e.target.checked ? rows.map((r) => r.id) : [])} /></th> : null}
                  <th>N° PV</th><th>Réf. labo</th><th>Réf. Proctor</th><th>Prélèvement</th><th>Statut</th><th>Client</th><th>Chantier</th><th>Entreprise</th><th>Centre</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={lot ? 11 : 10} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>{info?.[3]}</td></tr>
                ) : rows.map((r) => (
                  <tr key={r.id}>
                    {lot ? <td><input type="checkbox" checked={selection.includes(r.id)} aria-label={`Sélectionner le PV ${r.numero_pv}`} onChange={() => basculer(r.id)} /></td> : null}
                    <td><Link to={`/compactage/pvs/${r.id}`} className="code-badge">{r.numero_pv}</Link></td>
                    <td>{r.reference_labo ?? '—'}</td>
                    <td>{r.proctor.reference ?? '—'}</td>
                    <td>{r.date_prelevement ? formatAppDate(r.date_prelevement) : '—'}</td>
                    <td><span className={`beton-statut${r.cloture ? ' beton-statut--verrou' : ''}`}>{r.statut}</span> {r.statut_label}</td>
                    <td>{r.client?.name ?? '—'}</td>
                    <td>{r.chantier?.name ?? '—'}</td>
                    <td>{r.entreprise ?? '—'}</td>
                    <td>{r.centre?.code ?? '—'}</td>
                    <td className="data-table__actions"><Link to={`/compactage/pvs/${r.id}`} className="btn btn-secondary btn-sm">Ouvrir</Link></td>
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
