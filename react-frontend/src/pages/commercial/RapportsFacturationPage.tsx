import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { facturationApi, type FacturationRapportRow } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import SearchableSelect from '../../components/ds/SearchableSelect'
import StatusBadge, { rapportBcStatutBadgeProps } from '../../components/ds/StatusBadge'
import { STATUS_VARIANT_COLORS } from '../../lib/statusVariantColors'

type Onglet = 'non_factures' | 'factures'

const TABS: Array<{ key: Onglet; label: string; variant: keyof typeof STATUS_VARIANT_COLORS }> = [
  { key: 'non_factures', label: 'Rapports non facturés', variant: 'warning' },
  { key: 'factures', label: 'Rapports facturés', variant: 'success' },
]

type FilterKey = 'client' | 'chantier' | 'dossier' | 'bon_commande' | 'devis' | 'statut'

/** Options d'un filtre à partir des rapports chargés (id → libellé), triées. */
function optionsOf(rows: FacturationRapportRow[], pick: (r: FacturationRapportRow) => { id: string; label: string } | null) {
  const map = new Map<string, string>()
  rows.forEach((r) => {
    const o = pick(r)
    if (o) map.set(o.id, o.label)
  })
  return [...map.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'fr'))
}

const PICKERS: Record<FilterKey, (r: FacturationRapportRow) => { id: string; label: string } | null> = {
  client: (r) => (r.client ? { id: String(r.client.id), label: r.client.name } : null),
  chantier: (r) => (r.chantier ? { id: String(r.chantier.id), label: r.chantier.name } : null),
  dossier: (r) => (r.dossier ? { id: String(r.dossier.id), label: r.dossier.reference } : null),
  bon_commande: (r) => (r.bon_commande ? { id: String(r.bon_commande.id), label: r.bon_commande.numero } : null),
  devis: (r) => (r.devis ? { id: String(r.devis.id), label: r.devis.number } : null),
  statut: (r) => ({ id: r.statut, label: rapportBcStatutBadgeProps(r.statut).label }),
}

const FILTERS: Array<{ key: FilterKey; label: string; all: string }> = [
  { key: 'client', label: 'Client', all: 'Tous les clients' },
  { key: 'chantier', label: 'Chantier', all: 'Tous les chantiers' },
  { key: 'dossier', label: 'Dossier', all: 'Tous les dossiers' },
  { key: 'bon_commande', label: 'Bon de commande', all: 'Tous les BC' },
  { key: 'devis', label: 'Devis', all: 'Tous les devis' },
  { key: 'statut', label: 'Statut du rapport', all: 'Tous les statuts' },
]

/**
 * Module Facturation — fenêtre « Rapports » (volet Commercial) : toutes les références rapport,
 * séparées entre facturées (intégrées dans un attachement ou une facture) et non facturées.
 */
export default function RapportsFacturationPage() {
  const [tab, setTab] = useState<Onglet>('non_factures')
  const [filters, setFilters] = useState<Record<FilterKey, string>>({
    client: '', chantier: '', dossier: '', bon_commande: '', devis: '', statut: '',
  })
  const [search, setSearch] = useState('')

  const { data, isLoading, error } = useQuery({ queryKey: ['facturation-rapports'], queryFn: () => facturationApi.rapports() })
  const all = useMemo(() => data?.data ?? [], [data])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return all.filter((r) => {
      for (const f of FILTERS) {
        const v = filters[f.key]
        if (v && PICKERS[f.key](r)?.id !== v) return false
      }
      if (!q) return true
      return [
        r.numero, r.reference_rapport, r.titre, r.jalon_label, r.client?.name, r.chantier?.name, r.dossier?.reference,
        r.bon_commande?.numero, r.devis?.number, ...r.attachements.map((a) => a.numero), ...r.factures.map((f) => f.number),
      ].filter(Boolean).join(' ').toLowerCase().includes(q)
    })
  }, [all, filters, search])

  const rows = filtered.filter((r) => (tab === 'factures' ? r.facture : !r.facture))
  const counts = {
    factures: filtered.filter((r) => r.facture).length,
    non_factures: filtered.filter((r) => !r.facture).length,
  }
  const hasFilters = search.trim() !== '' || Object.values(filters).some(Boolean)

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Commercial' }, { label: 'Rapports' }]}
      moduleBarLabel="Commercial — Facturation"
      title="Rapports"
      subtitle="Suivi de toutes les références rapport par client et chantier : facturées (attachement ou facture) et restant à facturer."
      actions={
        <Link to="/devis" className="btn btn-secondary btn-sm">
          Créer un attachement depuis les devis
        </Link>
      }
    >
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
          {FILTERS.map((f) => (
            <label key={f.key} className="form-group">
              {f.label}
              <SearchableSelect
                options={optionsOf(all, PICKERS[f.key])}
                value={filters[f.key]}
                onChange={(v) => setFilters((cur) => ({ ...cur, [f.key]: v ? String(v) : '' }))}
                placeholder={f.all}
                emptyLabel={f.all}
              />
            </label>
          ))}
          <label className="form-group">
            Recherche
            <input type="search" value={search} placeholder="Réf. rapport, titre, attachement…" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
        {hasFilters ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ marginTop: '0.5rem' }}
            onClick={() => {
              setFilters({ client: '', chantier: '', dossier: '', bon_commande: '', devis: '', statut: '' })
              setSearch('')
            }}
          >
            Effacer les filtres
          </button>
        ) : null}
      </section>

      <div className="mission-task-list__filters" role="group" aria-label="Onglets de facturation">
        {TABS.map((t) => {
          const c = STATUS_VARIANT_COLORS[t.variant]
          const active = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={active}
              style={{ borderColor: c.color, background: active ? c.color : c.bg, color: active ? '#fff' : c.color }}
              onClick={() => setTab(t.key)}
            >
              {t.label} <strong>{counts[t.key]}</strong>
            </button>
          )
        })}
      </div>

      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading ? (
        <p className="muted">Chargement…</p>
      ) : rows.length === 0 ? (
        <p className="muted">Aucun rapport dans cet onglet pour ces critères.</p>
      ) : (
        <section className="card card--flush" style={{ marginTop: '0.75rem' }}>
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>Référence rapport</th>
                  <th>Client</th>
                  <th>Chantier</th>
                  <th>Statut</th>
                  <th>Titre du rapport</th>
                  <th>Dossier</th>
                  <th>Bon de commande</th>
                  <th>Devis</th>
                  {tab === 'factures' ? <th>Attachement / facture</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const st = rapportBcStatutBadgeProps(r.statut)
                  return (
                    <tr key={r.id}>
                      <td>
                        <Link to={`/rapport-bc/${r.id}`} className="link-inline">
                          <code className="code-badge">{r.reference_rapport ?? r.numero}</code>
                        </Link>
                        {r.jalon_label ? <div className="text-muted" style={{ fontSize: '0.75rem' }}>{r.jalon_label}</div> : null}
                      </td>
                      <td>{r.client?.name ?? '—'}</td>
                      <td>{r.chantier?.name ?? '—'}</td>
                      <td><StatusBadge variant={st.variant} size="sm">{st.label}</StatusBadge></td>
                      <td>{r.titre ?? '—'}</td>
                      <td>{r.dossier ? <Link to={`/dossiers/${r.dossier.id}`} className="link-inline">{r.dossier.reference}</Link> : '—'}</td>
                      <td>{r.bon_commande ? <Link to={`/bons-commande/${r.bon_commande.id}`} className="link-inline">{r.bon_commande.numero}</Link> : '—'}</td>
                      <td>{r.devis ? <Link to={`/devis/${r.devis.id}/editer`} className="link-inline">{r.devis.number}</Link> : '—'}</td>
                      {tab === 'factures' ? (
                        <td>
                          {r.attachements.map((a) => (
                            <div key={`a${a.id}`}><Link to={`/bons-livraison/${a.id}`} className="link-inline">{a.numero}</Link></div>
                          ))}
                          {r.factures.map((f) => (
                            <div key={`f${f.id}`}><Link to={`/factures/${f.id}/editer`} className="link-inline">{f.number}</Link></div>
                          ))}
                        </td>
                      ) : null}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </ModuleEntityShell>
  )
}
