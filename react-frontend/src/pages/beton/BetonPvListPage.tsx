import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { betonApi, type BetonPv } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'
import BetonPvFormModal from './BetonPvFormModal'

/** Contrôle de béton — fenêtre « Liste des PV » : consultation, création et modification des PV. */
export default function BetonPvListPage() {
  const qc = useQueryClient()
  const [client, setClient] = useState('')
  const [chantier, setChantier] = useState('')
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [numero, setNumero] = useState('')
  const [editing, setEditing] = useState<BetonPv | 'new' | null>(null)

  const { data: options } = useQuery({ queryKey: ['beton', 'options'], queryFn: betonApi.options })
  const { data, isLoading, error } = useQuery({
    queryKey: ['beton', 'pvs', du, au, numero],
    queryFn: () => betonApi.pvs({ du, au, numero }),
  })
  const all = useMemo(() => data?.data ?? [], [data])
  const clients = useMemo(() => uniq(all.map((p) => p.client)), [all])
  const chantiers = useMemo(() => uniq(all.filter((p) => !client || String(p.client?.id) === client).map((p) => p.chantier)), [all, client])
  const rows = all.filter((p) => (!client || String(p.client?.id) === client) && (!chantier || String(p.chantier?.id) === chantier))

  const openEdit = useMutation({ mutationFn: (id: number) => betonApi.pv(id), onSuccess: (pv) => setEditing(pv) })
  const remove = useMutation({
    mutationFn: (id: number) => betonApi.supprimerPv(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['beton'] }),
  })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="PV de prélèvement béton"
      subtitle="Chaque PV génère ses éprouvettes ; la date d’essai est la date de prélèvement plus l’âge."
      actions={<button type="button" className="btn btn-primary btn-sm" disabled={!options} onClick={() => setEditing('new')}>Nouveau PV</button>}
    >
      <BetonTabs />
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <label className="form-group">
            Client
            <SearchableSelect options={clients} value={client} onChange={(v) => { setClient(v ? String(v) : ''); setChantier('') }} placeholder="Tous les clients" emptyLabel="Tous les clients" />
          </label>
          <label className="form-group">
            Chantier
            <SearchableSelect options={chantiers} value={chantier} onChange={(v) => setChantier(v ? String(v) : '')} placeholder="Tous les chantiers" emptyLabel="Tous les chantiers" />
          </label>
          <label className="form-group">Prélèvement du<input type="date" value={du} onChange={(e) => setDu(e.target.value)} /></label>
          <label className="form-group">au<input type="date" value={au} onChange={(e) => setAu(e.target.value)} /></label>
          <label className="form-group">N° PV<input type="search" value={numero} placeholder="N° PV ou réf. labo" onChange={(e) => setNumero(e.target.value)} /></label>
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
                  <th>N° PV</th><th>Réf. labo</th><th>Prélèvement</th><th>Type</th><th>Client</th><th>Chantier</th>
                  <th>Lieu de prélèvement</th><th>Classe</th><th className="data-table__num">Éprouvettes</th><th>Âges</th><th>Technicien</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={12} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun PV pour ces critères.</td></tr>
                ) : rows.map((p) => (
                  <tr key={p.id}>
                    <td><span className="code-badge">{p.numero_pv}</span></td>
                    <td>{p.reference_labo ?? '—'}</td>
                    <td>{formatAppDate(p.date_prelevement)}</td>
                    <td>{p.type_essai_label}{p.antidate ? ' antidatée' : ''}</td>
                    <td>{p.client?.name ?? '—'}</td>
                    <td>{p.chantier?.name ?? '—'}</td>
                    <td>{p.lieu || '—'}</td>
                    <td>{p.classe_beton ?? '—'}</td>
                    <td className="data-table__num">{p.eprouvettes_validees}/{p.nombre_eprouvettes}</td>
                    <td>{p.ages}</td>
                    <td>{p.technicien?.name ?? '—'}</td>
                    <td className="data-table__actions">
                      <button type="button" className="btn btn-secondary btn-sm" disabled={openEdit.isPending} onClick={() => openEdit.mutate(p.id)}>{p.verrouille ? 'Consulter' : 'Modifier'}</button>
                      {!p.verrouille && (p.eprouvettes_validees === 0 || data?.admin) ? (
                        <button
                          type="button" className="btn btn-danger-outline btn-sm"
                          onClick={() => {
                            const message = p.eprouvettes_validees > 0
                              ? `Supprimer le PV ${p.numero_pv} ? Ses ${p.eprouvettes_validees} éprouvette(s) validée(s), leurs résultats et ses rapports seront supprimés définitivement.`
                              : `Supprimer le PV ${p.numero_pv} ?`
                            if (window.confirm(message)) remove.mutate(p.id)
                          }}
                        >
                          Supprimer
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {editing && options ? (
        <BetonPvFormModal
          pv={editing === 'new' ? null : editing}
          options={options}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); qc.invalidateQueries({ queryKey: ['beton'] }) }}
        />
      ) : null}
    </ModuleEntityShell>
  )
}

function uniq(items: Array<{ id: number; name: string } | null>) {
  const map = new Map<number, string>()
  items.forEach((i) => { if (i) map.set(i.id, i.name) })
  return [...map.entries()].map(([id, label]) => ({ id: String(id), label })).sort((a, b) => a.label.localeCompare(b.label))
}
