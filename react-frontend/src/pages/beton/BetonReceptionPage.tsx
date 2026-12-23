import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { betonApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'

type Onglet = 'a_receptionner' | 'receptionnes'

/**
 * Contrôle de béton — fenêtre « Réception » : les PV à réceptionner (date proposée = prélèvement + durée avant
 * démoulage, modifiable), validés en une fois, puis la liste des PV réceptionnés avec ses filtres.
 */
export default function BetonReceptionPage() {
  const qc = useQueryClient()
  const [onglet, setOnglet] = useState<Onglet>('a_receptionner')
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [numero, setNumero] = useState('')
  const [decoches, setDecoches] = useState<Set<number>>(new Set())
  const [message, setMessage] = useState('')
  const recus = onglet === 'receptionnes'

  const { data, isLoading, error } = useQuery({
    queryKey: ['beton', 'reception', onglet, recus ? du : '', recus ? au : '', recus ? numero : ''],
    queryFn: () => betonApi.pvs(recus ? { reception: onglet, reception_du: du, reception_au: au, numero } : { reception: onglet }),
  })
  const rows = useMemo(() => data?.data ?? [], [data])
  const choisis = rows.filter((p) => !decoches.has(p.id) && p.date_reception)
  const rafraichir = () => qc.invalidateQueries({ queryKey: ['beton'] })
  const update = useMutation({ mutationFn: (v: { id: number; date: string | null }) => betonApi.reception(v.id, v.date), onSuccess: rafraichir })
  const valider = useMutation({
    mutationFn: (v: { ids: number[]; annuler: boolean }) => betonApi.validerReception(v.ids, v.annuler),
    onSuccess: (res, v) => {
      setMessage(v.annuler ? 'Le PV est revenu dans les PV à réceptionner.' : `${res.valides} PV réceptionné(s) : ils sont passés dans l’onglet « PV réceptionnés ».`)
      setDecoches(new Set())
      rafraichir()
    },
  })
  const basculer = (id: number) => setDecoches((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton', to: '/beton/pvs' }, { label: 'Réception' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Réception des prélèvements béton"
      subtitle="Date de réception proposée = date de prélèvement + durée de conservation avant démoulage. Vérifiez-la, corrigez-la si besoin, puis validez."
      actions={!recus ? (
        <button type="button" className="btn btn-primary btn-sm" disabled={valider.isPending || choisis.length === 0} onClick={() => valider.mutate({ ids: choisis.map((p) => p.id), annuler: false })}>
          Valider la réception ({choisis.length})
        </button>
      ) : undefined}
    >
      <BetonTabs />
      <div className="mission-task-list__filters" role="tablist" aria-label="Réception">
        {([['a_receptionner', 'PV à réceptionner'], ['receptionnes', 'PV réceptionnés']] as Array<[Onglet, string]>).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={onglet === k} className={`beton-type${onglet === k ? ' beton-type--active' : ''}`} onClick={() => { setOnglet(k); setMessage('') }}>{label}</button>
        ))}
      </div>
      {recus ? (
        <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
          <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <label className="form-group">Date de réception du<input type="date" value={du} onChange={(e) => setDu(e.target.value)} /></label>
            <label className="form-group">au<input type="date" value={au} onChange={(e) => setAu(e.target.value)} /></label>
            <label className="form-group">N° PV<input type="search" value={numero} placeholder="N° PV ou réf. labo" onChange={(e) => setNumero(e.target.value)} /></label>
          </div>
        </section>
      ) : null}

      {message ? <p className="beton-message" role="status">{message}</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {update.error ? <p className="error">{(update.error as Error).message}</p> : null}
      {valider.error ? <p className="error">{(valider.error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  {!recus ? <th aria-label="Sélection" /> : null}
                  <th>N° PV</th><th>Réf. labo</th><th>Prélèvement</th><th>Date de réception</th>
                  {recus ? <th>Validée le</th> : <th>Date calculée</th>}
                  <th>Âges</th><th className="data-table__num">Éprouvettes</th><th>Technicien</th><th>Client</th><th>Chantier</th>
                  {recus && data?.peut_configurer ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={12} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>
                    {recus ? 'Aucun PV réceptionné pour ces critères.' : 'Aucun PV en attente de réception.'}
                  </td></tr>
                ) : rows.map((p) => (
                  <tr key={p.id}>
                    {!recus ? <td><input type="checkbox" checked={!decoches.has(p.id)} aria-label={`Sélectionner le PV ${p.numero_pv}`} onChange={() => basculer(p.id)} /></td> : null}
                    <td><span className="code-badge">{p.numero_pv}</span></td>
                    <td>{p.reference_labo ?? '—'}</td>
                    <td>{formatAppDate(p.date_prelevement)}</td>
                    <td>
                      {recus ? (p.date_reception ? formatAppDate(p.date_reception) : '—') : (
                        <input
                          type="date"
                          defaultValue={p.date_reception ?? ''}
                          key={`${p.id}-${p.date_reception ?? ''}`}
                          aria-label={`Date de réception du PV ${p.numero_pv}`}
                          onChange={(e) => update.mutate({ id: p.id, date: e.target.value || null })}
                        />
                      )}
                    </td>
                    {recus ? <td>{p.reception_validee_le ? formatAppDate(p.reception_validee_le) : '—'}</td> : (
                      <td>
                        {formatAppDate(p.reception_proposee)}
                        {p.date_reception && p.date_reception !== p.reception_proposee ? <span className="muted"> (corrigée)</span> : null}
                      </td>
                    )}
                    <td>{p.ages}</td>
                    <td className="data-table__num">{p.nombre_eprouvettes}</td>
                    <td>{p.technicien?.name ?? '—'}</td>
                    <td>{p.client?.name ?? '—'}</td>
                    <td>{p.chantier?.name ?? '—'}</td>
                    {recus && data?.peut_configurer ? (
                      <td className="data-table__actions">
                        <button type="button" className="btn btn-secondary btn-sm" disabled={valider.isPending} onClick={() => valider.mutate({ ids: [p.id], annuler: true })}>Remettre à réceptionner</button>
                      </td>
                    ) : null}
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
