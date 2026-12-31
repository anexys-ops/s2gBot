import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { betonApi, clientsApi, sitesApi, type BetonFiltresPv } from '../../api/client'
import SearchableSelect from '../../components/ds/SearchableSelect'

export const FILTRES_VIDES: Required<BetonFiltresPv> = { antidate: '', client_id: '', site_id: '', type_essai: '', type_prelevement: '', entreprise: '', du: '', au: '', numero: '' }

/** Critères communs aux fenêtres Rapports, Récapitulatif et Lieux : client, chantier, entreprise, type, prélèvement, dates. */
export default function BetonFiltres({ value, onChange, champs }: {
  value: Required<BetonFiltresPv>
  onChange: (v: Required<BetonFiltresPv>) => void
  champs: Array<keyof BetonFiltresPv>
}) {
  const set = (patch: Partial<BetonFiltresPv>) => onChange({ ...value, ...patch })
  const { data: options } = useQuery({ queryKey: ['beton', 'options'], queryFn: betonApi.options })
  const { data: clients } = useQuery({ queryKey: ['clients', 'beton'], queryFn: () => clientsApi.options() })
  const { data: sites } = useQuery({
    queryKey: ['sites', 'beton', value.client_id],
    queryFn: () => sitesApi.options({ client_id: Number(value.client_id) }),
    enabled: value.client_id !== '',
  })
  const clientOptions = useMemo(() => {
    const rows = (Array.isArray(clients) ? clients : (clients as { data?: Array<{ id: number; name: string }> } | undefined)?.data) ?? []
    return rows.map((c) => ({ id: String(c.id), label: c.name }))
  }, [clients])
  const a = (k: keyof BetonFiltresPv) => champs.includes(k)

  return (
    <section className="card no-print" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
      <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        {a('client_id') ? (
          <label className="form-group">
            Client
            <SearchableSelect options={clientOptions} value={value.client_id} onChange={(v) => set({ client_id: v ? String(v) : '', site_id: '' })} placeholder="Tous les clients" emptyLabel="Tous les clients" />
          </label>
        ) : null}
        {a('site_id') ? (
          <label className="form-group">
            Chantier / projet
            <select value={value.site_id} disabled={!value.client_id} onChange={(e) => set({ site_id: e.target.value })}>
              <option value="">{value.client_id ? 'Tous les chantiers' : 'Choisir d’abord un client'}</option>
              {(sites ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        ) : null}
        {a('entreprise') ? <label className="form-group">Entreprise<input value={value.entreprise} placeholder="Toutes les entreprises" onChange={(e) => set({ entreprise: e.target.value })} /></label> : null}
        {a('type_essai') ? (
          <label className="form-group">
            Type d’essai
            <select value={value.type_essai} onChange={(e) => set({ type_essai: e.target.value })}>
              <option value="">Tous les types</option>
              {(options?.types ?? []).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
        ) : null}
        {a('type_prelevement') ? <label className="form-group">Type de prélèvement<input value={value.type_prelevement} placeholder="Tous les prélèvements" onChange={(e) => set({ type_prelevement: e.target.value })} /></label> : null}
        {a('du') ? <label className="form-group">Prélèvement du<input type="date" value={value.du} onChange={(e) => set({ du: e.target.value })} /></label> : null}
        {a('au') ? <label className="form-group">au<input type="date" value={value.au} onChange={(e) => set({ au: e.target.value })} /></label> : null}
        {a('numero') ? <label className="form-group">N° PV<input type="search" value={value.numero} onChange={(e) => set({ numero: e.target.value })} /></label> : null}
      </div>
    </section>
  )
}
