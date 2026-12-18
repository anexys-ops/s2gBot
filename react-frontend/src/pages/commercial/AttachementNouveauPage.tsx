import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { facturationApi, type AttachementJalon } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import Modal from '../../components/Modal'
import StatusBadge, { rapportBcStatutBadgeProps } from '../../components/ds/StatusBadge'
import { formatAppDate, formatMoney } from '../../lib/appLocale'

const jalonId = (j: AttachementJalon) => `${j.bon_commande_id}|${j.jalon_key}`

/**
 * Module Facturation — « Transformer en attachement » : devis d'un même client et chantier,
 * sélection des références rapport par jalon (quantité = nombre de références), puis validation.
 */
export default function AttachementNouveauPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const quoteIds = useMemo(
    () => (params.get('devis') ?? '').split(',').map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0),
    [params],
  )

  const { data, isLoading, error } = useQuery({
    queryKey: ['attachement-preparer', quoteIds],
    queryFn: () => facturationApi.preparerAttachement(quoteIds),
    enabled: quoteIds.length > 0,
  })

  const [selection, setSelection] = useState<Record<string, number[]>>({})
  const [picking, setPicking] = useState<AttachementJalon | null>(null)
  const [draft, setDraft] = useState<number[]>([])
  const [contactId, setContactId] = useState<number | '' | null>(null)
  const [notes, setNotes] = useState('')
  const [saveError, setSaveError] = useState('')

  const effectiveContact = contactId === null ? (data?.contact_id ?? '') : contactId
  const jalons = data?.jalons ?? []
  const totalRefs = Object.values(selection).reduce((n, ids) => n + ids.length, 0)
  const totalHt = jalons.reduce((sum, j) => sum + (selection[jalonId(j)]?.length ?? 0) * (j.prix_unitaire_ht ?? 0), 0)

  const create = useMutation({
    mutationFn: () =>
      facturationApi.creerAttachement({
        quote_ids: quoteIds,
        contact_id: effectiveContact === '' ? null : Number(effectiveContact),
        notes: notes.trim() || null,
        jalons: jalons
          .filter((j) => (selection[jalonId(j)]?.length ?? 0) > 0)
          .map((j) => ({ bon_commande_id: j.bon_commande_id, jalon_key: j.jalon_key, rapport_ids: selection[jalonId(j)] })),
      }),
    onSuccess: async (bl) => {
      await queryClient.invalidateQueries({ queryKey: ['facturation-rapports'] })
      await queryClient.invalidateQueries({ queryKey: ['operations'] })
      await queryClient.invalidateQueries({ queryKey: ['attachements'] })
      navigate(`/attachements/${bl.id}`)
    },
    onError: (e) => setSaveError((e as Error).message),
  })

  const openPicker = (j: AttachementJalon) => {
    setDraft(selection[jalonId(j)] ?? [])
    setPicking(j)
  }

  if (quoteIds.length === 0) {
    return (
      <ModuleEntityShell breadcrumbs={[{ label: 'Devis', to: '/devis' }, { label: 'Nouvel attachement' }]} moduleBarLabel="Commercial — Facturation" title="Nouvel attachement">
        <p className="muted">Sélectionnez un ou plusieurs devis dans la <Link to="/devis">liste des devis</Link>, puis « Transformer en attachement ».</p>
      </ModuleEntityShell>
    )
  }

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Devis', to: '/devis' }, { label: 'Nouvel attachement' }]}
      moduleBarLabel="Commercial — Facturation"
      title="Nouvel attachement"
      subtitle="Choisissez, jalon par jalon, les références rapport à intégrer : la quantité est le nombre de références sélectionnées."
    >
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading || !data ? (
        isLoading ? <p className="muted">Chargement…</p> : null
      ) : (
        <>
          <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <div><div className="text-muted">Client</div><strong>{data.client.name}</strong></div>
              <div><div className="text-muted">Chantier</div><strong>{data.chantier?.name ?? '—'}</strong></div>
              <div>
                <div className="text-muted">Devis sélectionnés</div>
                {data.devis.map((d) => (
                  <Link key={d.id} to={`/devis/${d.id}/editer`} className="link-inline" style={{ marginRight: '0.5rem' }}>
                    <code className="code-badge">{d.number}</code>
                  </Link>
                ))}
              </div>
              <div>
                <div className="text-muted">Bons de commande</div>
                {data.bons_commande.map((bc) => (
                  <div key={bc.id}>
                    <Link to={`/bons-commande/${bc.id}`} className="link-inline">{bc.numero}</Link>
                    {bc.reference_bc_client ? <span className="text-muted"> · cde client {bc.reference_bc_client}</span> : null}
                    {bc.date_commande ? <span className="text-muted"> · {formatAppDate(bc.date_commande)}</span> : null}
                  </div>
                ))}
              </div>
              <label className="form-group">
                Interlocuteur
                <select value={effectiveContact} onChange={(e) => setContactId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">—</option>
                  {data.contacts.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ''}</option>
                  ))}
                </select>
              </label>
              <label className="form-group">
                Notes
                <input type="text" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </div>
          </section>

          <section className="card card--flush">
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead>
                  <tr>
                    <th>Jalon</th>
                    <th>Devis / BC</th>
                    <th className="data-table__num">PU HT</th>
                    <th>Références</th>
                    <th className="data-table__num">Quantité</th>
                    <th className="data-table__actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {jalons.map((j) => {
                    const ids = selection[jalonId(j)] ?? []
                    const available = j.rapports.filter((r) => r.selectable).length
                    return (
                      <tr key={jalonId(j)}>
                        <td>
                          {j.code ? <code className="code-badge" style={{ marginRight: '0.35rem' }}>{j.code}</code> : null}
                          {j.label}
                        </td>
                        <td>
                          {j.quote_number ?? '—'}
                          <div className="text-muted" style={{ fontSize: '0.75rem' }}>{j.bon_commande_numero}</div>
                        </td>
                        <td className="data-table__num">{j.prix_unitaire_ht !== null ? formatMoney(j.prix_unitaire_ht) : '—'}</td>
                        <td>
                          {ids.length
                            ? j.rapports.filter((r) => ids.includes(r.id)).map((r) => r.reference_rapport ?? r.numero).join(', ')
                            : <span className="text-muted">{available ? `${available} référence(s) disponible(s)` : 'Aucune référence disponible'}</span>}
                        </td>
                        <td className="data-table__num"><strong>{ids.length}</strong></td>
                        <td className="data-table__actions">
                          <button type="button" className="btn btn-secondary btn-sm" disabled={j.rapports.length === 0} onClick={() => openPicker(j)}>
                            Références rapport
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', margin: '1rem 0', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" disabled={totalRefs === 0 || create.isPending} onClick={() => { setSaveError(''); create.mutate() }}>
              {create.isPending ? 'Création…' : 'Valider l’attachement'}
            </button>
            <span>
              {totalRefs} référence(s) · total HT estimé <strong>{formatMoney(totalHt)}</strong>
            </span>
          </div>
          {saveError ? <p className="error">{saveError}</p> : null}
        </>
      )}

      {picking ? (
        <Modal title={`Références rapport — ${picking.label}`} onClose={() => setPicking(null)} size="wide">
          <p className="muted" style={{ marginTop: 0 }}>
            Rapports du jalon sur {picking.bon_commande_numero} : seuls les rapports validés et non intégrés dans un autre attachement sont sélectionnables.
          </p>
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th aria-label="Sélection" />
                  <th>Référence rapport</th>
                  <th>Titre</th>
                  <th>N° PV</th>
                  <th>Réf. labo</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {picking.rapports.map((r) => {
                  const st = rapportBcStatutBadgeProps(r.statut)
                  const checked = draft.includes(r.id)
                  return (
                    <tr key={r.id} style={r.selectable ? undefined : { opacity: 0.6 }}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={!r.selectable}
                          checked={checked}
                          aria-label={`Sélectionner ${r.reference_rapport ?? r.numero}`}
                          onChange={() => setDraft((cur) => (checked ? cur.filter((id) => id !== r.id) : [...cur, r.id]))}
                        />
                      </td>
                      <td>
                        <code className="code-badge">{r.reference_rapport ?? r.numero}</code>
                        {r.motif ? <div className="text-muted" style={{ fontSize: '0.72rem' }}>{r.motif}</div> : null}
                      </td>
                      <td>{r.titre ?? '—'}</td>
                      <td>{r.numero_pv ?? '—'}</td>
                      <td>{r.reference_labo ?? '—'}</td>
                      <td><StatusBadge variant={st.variant} size="sm">{st.label}</StatusBadge></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="modal-actions" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setPicking(null)}>Annuler</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setSelection((cur) => ({ ...cur, [jalonId(picking)]: draft }))
                setPicking(null)
              }}
            >
              Valider la sélection ({draft.length})
            </button>
          </div>
        </Modal>
      ) : null}
    </ModuleEntityShell>
  )
}
