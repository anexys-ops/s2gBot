import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { facturationApi, ATTACHEMENT_STATUT_LABELS, type AttachementRow, type AttachementStatut } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import SearchableSelect from '../../components/ds/SearchableSelect'
import StatusBadge, { type StatusBadgeVariant } from '../../components/ds/StatusBadge'
import { STATUS_VARIANT_COLORS } from '../../lib/statusVariantColors'
import { formatAppDate, formatMoney } from '../../lib/appLocale'

export const ATTACHEMENT_STATUT_VARIANT: Record<AttachementStatut, StatusBadgeVariant> = {
  en_cours: 'warning',
  envoye: 'info',
  valide: 'success',
  cloture: 'neutral',
}

const TABS: Array<{ key: '' | AttachementStatut; label: string; variant: StatusBadgeVariant }> = [
  { key: '', label: 'Tous', variant: 'primary' },
  { key: 'en_cours', label: 'En cours', variant: 'warning' },
  { key: 'envoye', label: 'Envoyés', variant: 'info' },
  { key: 'valide', label: 'Validés', variant: 'success' },
  { key: 'cloture', label: 'Clôturés', variant: 'neutral' },
]

/**
 * Module Facturation — fenêtre « Attachements » : chaque agent voit les attachements qui lui sont
 * affectés, le responsable voit tout et peut filtrer par agent.
 */
export default function AttachementsListPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<'' | AttachementStatut>('')
  const [client, setClient] = useState('')
  const [agent, setAgent] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Map<number, AttachementRow>>(new Map())
  const [selError, setSelError] = useState('')

  const toggle = (r: AttachementRow) => {
    setSelError('')
    setSelected((cur) => {
      const next = new Map(cur)
      if (next.has(r.id)) next.delete(r.id)
      else next.set(r.id, r)
      return next
    })
  }
  const transformer = () => {
    const list = [...selected.values()]
    const one = list[0]
    if (list.some((r) => r.client?.id !== one.client?.id)) return setSelError('Les attachements doivent appartenir au même client.')
    if (list.some((r) => r.chantier?.id !== one.chantier?.id)) return setSelError('Les attachements doivent concerner le même chantier.')
    if (list.some((r) => r.statut !== one.statut)) return setSelError('Les attachements doivent avoir le même statut.')
    if (one.statut !== 'valide') return setSelError('Seuls les attachements « Validé » peuvent être transformés en facture.')
    navigate(`/attachements/facture?ids=${list.map((r) => r.id).join(',')}`)
  }

  const { data, isLoading, error } = useQuery({ queryKey: ['attachements'], queryFn: () => facturationApi.attachements() })
  const all = useMemo(() => data?.data ?? [], [data])

  const clients = useMemo(() => {
    const m = new Map<string, string>()
    all.forEach((r) => r.client && m.set(String(r.client.id), r.client.name))
    return [...m.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'fr'))
  }, [all])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return all.filter((r) => {
      if (client && String(r.client?.id ?? '') !== client) return false
      if (agent === 'none' ? r.agent !== null : agent && String(r.agent?.id ?? '') !== agent) return false
      if (!q) return true
      return [
        r.numero, r.client?.name, r.chantier?.name, r.interlocuteur?.name, r.agent?.name, ...r.references,
        ...r.bons_commande.flatMap((bc) => [bc.numero, bc.reference_bc_client, bc.quote?.number]),
      ].filter(Boolean).join(' ').toLowerCase().includes(q)
    })
  }, [all, client, agent, search])

  const counts = useMemo(() => {
    const c: Record<string, number> = { '': filtered.length }
    filtered.forEach((r) => { c[r.statut] = (c[r.statut] ?? 0) + 1 })
    return c
  }, [filtered])
  const rows = filtered.filter((r) => !tab || r.statut === tab)
  const totals = rows.reduce((t, r) => ({ ht: t.ht + r.montant_ht, tva: t.tva + r.montant_tva, ttc: t.ttc + r.montant_ttc }), { ht: 0, tva: 0, ttc: 0 })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Commercial' }, { label: 'Attachements' }]}
      moduleBarLabel="Commercial — Facturation"
      title="Attachements"
      subtitle={data?.responsable
        ? 'Tous les attachements, avec l’agent chargé du suivi.'
        : 'Les attachements dont vous êtes l’agent chargé du suivi.'}
      actions={
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={selected.size === 0} onClick={transformer}>
            Transformer en facture ({selected.size})
          </button>
          <Link to="/devis" className="btn btn-secondary btn-sm">
            Créer un attachement depuis les devis
          </Link>
        </div>
      }
    >
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <label className="form-group">
            Client
            <SearchableSelect options={clients} value={client} onChange={(v) => setClient(v ? String(v) : '')} placeholder="Tous les clients" emptyLabel="Tous les clients" />
          </label>
          {data?.responsable ? (
            <label className="form-group">
              Agent chargé du suivi
              <SearchableSelect
                options={[{ id: 'none', label: 'Non affecté' }, ...data.agents.map((a) => ({ id: String(a.id), label: a.name }))]}
                value={agent}
                onChange={(v) => setAgent(v ? String(v) : '')}
                placeholder="Tous les agents"
                emptyLabel="Tous les agents"
              />
            </label>
          ) : null}
          <label className="form-group">
            Recherche
            <input type="search" value={search} placeholder="Code, référence rapport, BC, commande client…" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
      </section>

      <div className="mission-task-list__filters" role="group" aria-label="Statut des attachements">
        {TABS.map((t) => {
          const c = STATUS_VARIANT_COLORS[t.variant]
          const active = tab === t.key
          return (
            <button
              key={t.key || 'all'}
              type="button"
              aria-pressed={active}
              style={{ borderColor: c.color, background: active ? c.color : c.bg, color: active ? '#fff' : c.color }}
              onClick={() => setTab(t.key)}
            >
              {t.label} ({counts[t.key] ?? 0})
            </button>
          )
        })}
      </div>

      {selError ? <p className="error">{selError}</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th aria-label="Sélection" />
                  <th>Code</th>
                  <th>Date</th>
                  <th>Statut</th>
                  <th>Client</th>
                  <th>Chantier</th>
                  <th className="data-table__num">HT</th>
                  <th className="data-table__num">TVA</th>
                  <th className="data-table__num">TTC</th>
                  <th>Références</th>
                  <th>BC</th>
                  <th>Réf. commande client</th>
                  <th>Date commande</th>
                  <th>Interlocuteur</th>
                  <th>Agent</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={15} className="muted">Aucun attachement.</td></tr>
                ) : rows.map((r) => (
                  <Row key={r.id} r={r} checked={selected.has(r.id)} onToggle={() => toggle(r)} onOpen={() => navigate(`/attachements/${r.id}`)} />
                ))}
              </tbody>
              {rows.length ? (
                <tfoot>
                  <tr>
                    <td colSpan={6}><strong>Total ({rows.length})</strong></td>
                    <td className="data-table__num"><strong>{formatMoney(totals.ht)}</strong></td>
                    <td className="data-table__num">{formatMoney(totals.tva)}</td>
                    <td className="data-table__num"><strong>{formatMoney(totals.ttc)}</strong></td>
                    <td colSpan={6} />
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </section>
      )}
    </ModuleEntityShell>
  )
}

function Row({ r, checked, onToggle, onOpen }: { r: AttachementRow; checked: boolean; onToggle: () => void; onOpen: () => void }) {
  const refs = r.references
  return (
    <tr className="data-table__row--clickable" onClick={onOpen} style={{ cursor: 'pointer' }}>
      <td className="data-table__action-cell" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={checked}
          disabled={r.factures.length > 0}
          title={r.factures.length ? `Facturé : ${r.factures.map((f) => f.number).join(', ')}` : undefined}
          aria-label={`Sélectionner ${r.numero}`}
          onChange={onToggle}
        />
      </td>
      <td><Link to={`/attachements/${r.id}`} onClick={(e) => e.stopPropagation()} className="link-inline"><code className="code-badge">{r.numero}</code></Link></td>
      <td>{r.date ? formatAppDate(r.date) : '—'}</td>
      <td><StatusBadge variant={ATTACHEMENT_STATUT_VARIANT[r.statut]} size="sm">{ATTACHEMENT_STATUT_LABELS[r.statut]}</StatusBadge></td>
      <td>{r.client?.name ?? '—'}</td>
      <td>{r.chantier?.name ?? '—'}</td>
      <td className="data-table__num">{formatMoney(r.montant_ht)}</td>
      <td className="data-table__num">{formatMoney(r.montant_tva)}</td>
      <td className="data-table__num">{formatMoney(r.montant_ttc)}</td>
      <td title={refs.join(', ')}>
        {refs.length ? (refs.length > 3 ? `${refs.slice(0, 3).join(', ')} +${refs.length - 3}` : refs.join(', ')) : <span className="text-muted">—</span>}
      </td>
      <td>{r.bons_commande.map((bc) => bc.numero).join(', ') || '—'}</td>
      <td>{r.bons_commande.map((bc) => bc.reference_bc_client).filter(Boolean).join(', ') || '—'}</td>
      <td>{r.bons_commande.map((bc) => (bc.date_commande ? formatAppDate(bc.date_commande) : null)).filter(Boolean).join(', ') || '—'}</td>
      <td>{r.interlocuteur?.name ?? '—'}</td>
      <td>{r.agent?.name ?? <span className="text-muted">Non affecté</span>}</td>
    </tr>
  )
}
