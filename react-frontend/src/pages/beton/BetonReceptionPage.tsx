import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { betonApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'

/** Contrôle de béton — fenêtre « Réception » : PV, réf. labo, date de réception (modifiable), technicien, âges. */
export default function BetonReceptionPage() {
  const qc = useQueryClient()
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [numero, setNumero] = useState('')

  const { data, isLoading, error } = useQuery({
    queryKey: ['beton', 'reception', du, au, numero],
    queryFn: () => betonApi.pvs({ reception_du: du, reception_au: au, numero }),
  })
  const rows = useMemo(() => data?.data ?? [], [data])
  const update = useMutation({
    mutationFn: (v: { id: number; date: string | null }) => betonApi.reception(v.id, v.date),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['beton'] }),
  })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton', to: '/beton/pvs' }, { label: 'Réception' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Réception des prélèvements béton"
      subtitle="La date de réception se corrige directement dans le tableau."
    >
      <BetonTabs />
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <label className="form-group">Réception du<input type="date" value={du} onChange={(e) => setDu(e.target.value)} /></label>
          <label className="form-group">au<input type="date" value={au} onChange={(e) => setAu(e.target.value)} /></label>
          <label className="form-group">N° PV<input type="search" value={numero} placeholder="N° PV ou réf. labo" onChange={(e) => setNumero(e.target.value)} /></label>
        </div>
      </section>

      {error ? <p className="error">{(error as Error).message}</p> : null}
      {update.error ? <p className="error">{(update.error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>N° PV</th><th>Réf. labo</th><th>Prélèvement</th><th>Date de réception</th><th>Âges</th>
                  <th className="data-table__num">Éprouvettes</th><th>Technicien</th><th>Client</th><th>Chantier</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={9} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun PV pour ces critères.</td></tr>
                ) : rows.map((p) => (
                  <tr key={p.id}>
                    <td><span className="code-badge">{p.numero_pv}</span></td>
                    <td>{p.reference_labo ?? '—'}</td>
                    <td>{formatAppDate(p.date_prelevement)}</td>
                    <td>
                      <input
                        type="date"
                        defaultValue={p.date_reception ?? ''}
                        key={`${p.id}-${p.date_reception ?? ''}`}
                        aria-label={`Date de réception du PV ${p.numero_pv}`}
                        onChange={(e) => update.mutate({ id: p.id, date: e.target.value || null })}
                      />
                    </td>
                    <td>{p.ages}</td>
                    <td className="data-table__num">{p.nombre_eprouvettes}</td>
                    <td>{p.technicien?.name ?? '—'}</td>
                    <td>{p.client?.name ?? '—'}</td>
                    <td>{p.chantier?.name ?? '—'}</td>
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
