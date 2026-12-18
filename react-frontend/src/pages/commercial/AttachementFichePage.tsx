import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  facturationApi,
  ATTACHEMENT_STATUT_LABELS,
  type AttachementFiche,
  type AttachementJalon,
  type AttachementStatut,
} from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import Modal from '../../components/Modal'
import StatusBadge, { rapportBcStatutBadgeProps } from '../../components/ds/StatusBadge'
import { formatAppDate, formatMoney } from '../../lib/appLocale'
import { ATTACHEMENT_STATUT_VARIANT } from './AttachementsListPage'

const ORDER: AttachementStatut[] = ['en_cours', 'envoye', 'valide', 'cloture']
const jalonId = (j: { bon_commande_id: number; jalon_key: string }) => `${j.bon_commande_id}|${j.jalon_key}`

function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

/** Impression de l'attachement sans prix unitaires ni montants. */
function imprimer(a: AttachementFiche) {
  const w = window.open('', '_blank')
  if (!w) return
  const bcs = a.bons_commande
  const rows = a.jalons.map((j) => `
    <tr>
      <td>${esc(j.label)}</td>
      <td>${esc(j.quote_number ?? '')}<br><small>${esc(j.bon_commande_numero ?? '')}</small></td>
      <td class="num">${esc(j.quantite)}</td>
      <td>${esc(j.unite ?? '')}</td>
      <td>${esc(j.references.map((r) => r.reference).join(', '))}</td>
    </tr>`).join('')
  w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Attachement ${esc(a.numero)}</title>
  <style>
    body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111;margin:24px}
    h1{font-size:18px;margin:0 0 4px}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px;margin:16px 0}
    .grid div span{color:#555}
    table{width:100%;border-collapse:collapse;margin-top:12px}
    th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}
    th{background:#eee}
    .num{text-align:right}
    .sign{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:40px}
    .sign div{border-top:1px solid #999;padding-top:6px;height:70px}
  </style></head><body>
  <h1>Attachement ${esc(a.numero)}</h1>
  <div>Date : ${esc(a.date ? formatAppDate(a.date) : '')}</div>
  <div class="grid">
    <div><span>Client :</span> ${esc(a.client?.name ?? '')}</div>
    <div><span>Chantier :</span> ${esc(a.chantier?.name ?? '')}</div>
    <div><span>Devis :</span> ${esc([...new Set(bcs.map((b) => b.quote?.number).filter(Boolean))].join(', '))}</div>
    <div><span>Bons de commande :</span> ${esc(bcs.map((b) => b.numero).join(', '))}</div>
    <div><span>Réf. commande client :</span> ${esc(bcs.map((b) => b.reference_bc_client).filter(Boolean).join(', '))}</div>
    <div><span>Date commande :</span> ${esc(bcs.map((b) => (b.date_commande ? formatAppDate(b.date_commande) : '')).filter(Boolean).join(', '))}</div>
    <div><span>Interlocuteur :</span> ${esc(a.interlocuteur?.name ?? '')}</div>
    <div><span>Chargé du suivi :</span> ${esc(a.agent?.name ?? '')}</div>
  </div>
  <table><thead><tr><th>Jalon</th><th>Devis / BC</th><th class="num">Quantité</th><th>Unité</th><th>Références rapport</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="sign"><div>Pour le laboratoire</div><div>Pour le client (bon pour accord)</div></div>
  <script>window.onload=function(){window.print()}</script>
  </body></html>`)
  w.document.close()
}

export default function AttachementFichePage() {
  const { id } = useParams()
  const attId = Number(id)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: a, isLoading, error } = useQuery({
    queryKey: ['attachement', attId],
    queryFn: () => facturationApi.attachement(attId),
    enabled: Number.isInteger(attId) && attId > 0,
  })

  const [statutCible, setStatutCible] = useState<AttachementStatut | null>(null)
  const [enteteOpen, setEnteteOpen] = useState(false)
  const [refsOpen, setRefsOpen] = useState(false)
  const [simulationOpen, setSimulationOpen] = useState(false)

  const onSaved = (fiche: AttachementFiche) => {
    queryClient.setQueryData(['attachement', attId], fiche)
    void queryClient.invalidateQueries({ queryKey: ['attachements'] })
    void queryClient.invalidateQueries({ queryKey: ['facturation-rapports'] })
  }

  const totals = useMemo(() => ({
    ht: a?.montant_ht ?? 0, tva: a?.montant_tva ?? 0, ttc: a?.montant_ttc ?? 0,
  }), [a])

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Commercial' }, { label: 'Attachements', to: '/attachements' }, { label: a?.numero ?? '…' }]}
      moduleBarLabel="Commercial — Facturation"
      title={a ? `Attachement ${a.numero}` : 'Attachement'}
      actions={a ? (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {a.droits.modifier ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRefsOpen(true)}>Modifier les références</button>
          ) : null}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEnteteOpen(true)}>Modifier l’en-tête</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSimulationOpen(true)}>Simulation facture</button>
          {a.statut === 'valide' && a.factures.length === 0 ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(`/attachements/facture?ids=${a.id}`)}>Transformer en facture</button>
          ) : null}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => imprimer(a)}>Imprimer</button>
        </div>
      ) : null}
    >
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading || !a ? (isLoading ? <p className="muted">Chargement…</p> : null) : (
        <>
          <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              <StatusBadge variant={ATTACHEMENT_STATUT_VARIANT[a.statut]}>{ATTACHEMENT_STATUT_LABELS[a.statut]}</StatusBadge>
              <span className="text-muted">
                {ORDER.map((s) => ATTACHEMENT_STATUT_LABELS[s]).join(' → ')}
              </span>
              <span style={{ flex: 1 }} />
              {a.droits.transitions.map((s) => {
                const back = ORDER.indexOf(s) < ORDER.indexOf(a.statut)
                return (
                  <button key={s} type="button" className={back ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'} onClick={() => setStatutCible(s)}>
                    {back ? `Revenir à « ${ATTACHEMENT_STATUT_LABELS[s]} »` : `Passer à « ${ATTACHEMENT_STATUT_LABELS[s]} »`}
                  </button>
                )
              })}
            </div>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <Info label="Date">{a.date ? formatAppDate(a.date) : '—'}</Info>
              <Info label="Client">{a.client?.name ?? '—'}</Info>
              <Info label="Chantier">{a.chantier?.name ?? '—'}</Info>
              <Info label="Dossier">{a.dossier ? <Link className="link-inline" to={`/dossiers/${a.dossier.id}`}>{a.dossier.reference}</Link> : '—'}</Info>
              <Info label="Devis / bons de commande">
                {a.bons_commande.map((bc) => (
                  <div key={bc.id}>
                    {bc.quote ? <Link className="link-inline" to={`/devis/${bc.quote.id}/editer`}>{bc.quote.number}</Link> : '—'}
                    {' · '}
                    <Link className="link-inline" to={`/bons-commande/${bc.id}`}>{bc.numero}</Link>
                    {bc.reference_bc_client ? <span className="text-muted"> · cde client {bc.reference_bc_client}</span> : null}
                    {bc.date_commande ? <span className="text-muted"> du {formatAppDate(bc.date_commande)}</span> : null}
                  </div>
                ))}
              </Info>
              <Info label="Interlocuteur">{a.interlocuteur?.name ?? '—'}</Info>
              <Info label="Agent chargé du suivi">{a.agent?.name ?? <span className="text-muted">Non affecté</span>}</Info>
              <Info label="Montants">
                HT <strong>{formatMoney(totals.ht)}</strong> · TVA {formatMoney(totals.tva)} · TTC <strong>{formatMoney(totals.ttc)}</strong>
              </Info>
              {a.factures.length ? (
                <Info label="Facture">
                  {a.factures.map((f) => <Link key={f.id} className="link-inline" to={`/factures/${f.id}/editer`} style={{ marginRight: '0.5rem' }}>{f.number}</Link>)}
                </Info>
              ) : null}
              {a.notes ? <Info label="Notes">{a.notes}</Info> : null}
              <Info label="Document technique"><Link className="link-inline" to={`/bons-livraison/${a.id}`}>Voir le BL {a.numero}</Link></Info>
            </div>
          </section>

          <section className="card card--flush" style={{ marginBottom: '1rem' }}>
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead>
                  <tr>
                    <th>Jalon</th>
                    <th>Devis / BC</th>
                    <th>Références rapport</th>
                    <th className="data-table__num">Quantité</th>
                    <th className="data-table__num">PU HT</th>
                    <th className="data-table__num">Montant HT</th>
                  </tr>
                </thead>
                <tbody>
                  {a.jalons.map((j) => (
                    <tr key={jalonId(j)}>
                      <td>{j.label}</td>
                      <td>{j.quote_number ?? '—'}<div className="text-muted" style={{ fontSize: '0.75rem' }}>{j.bon_commande_numero}</div></td>
                      <td>{j.references.map((r) => r.reference).join(', ') || '—'}</td>
                      <td className="data-table__num"><strong>{j.quantite}</strong>{j.unite ? ` ${j.unite}` : ''}</td>
                      <td className="data-table__num">{j.prix_unitaire_ht !== null ? formatMoney(j.prix_unitaire_ht) : '—'}</td>
                      <td className="data-table__num">{formatMoney(j.montant_ht)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card" style={{ padding: '0.75rem 1rem' }}>
            <h3 style={{ marginTop: 0 }}>Historique</h3>
            {a.historique.length === 0 ? <p className="muted">Aucune modification enregistrée.</p> : (
              <div className="table-wrap">
                <table className="data-table data-table--compact">
                  <thead><tr><th>Date</th><th>Par</th><th>Modification</th><th>Commentaire</th></tr></thead>
                  <tbody>
                    {a.historique.map((h) => (
                      <tr key={h.id}>
                        <td>{h.date ? new Date(h.date).toLocaleString('fr-FR') : '—'}</td>
                        <td>{h.user?.name ?? '—'}</td>
                        <td>{h.description}</td>
                        <td>{h.commentaire ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {statutCible ? <StatutModal a={a} cible={statutCible} onClose={() => setStatutCible(null)} onSaved={onSaved} /> : null}
          {enteteOpen ? <EnteteModal a={a} onClose={() => setEnteteOpen(false)} onSaved={onSaved} /> : null}
          {refsOpen ? <ReferencesModal a={a} onClose={() => setRefsOpen(false)} onSaved={onSaved} /> : null}
          {simulationOpen ? <SimulationModal a={a} onClose={() => setSimulationOpen(false)} /> : null}
        </>
      )}
    </ModuleEntityShell>
  )
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-muted">{label}</div>
      <div>{children}</div>
    </div>
  )
}

type ModalProps = { a: AttachementFiche; onClose: () => void; onSaved: (f: AttachementFiche) => void }

function Actions({ onClose, onSave, pending, label, disabled }: { onClose: () => void; onSave: () => void; pending: boolean; label: string; disabled?: boolean }) {
  return (
    <div className="modal-actions" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
      <button type="button" className="btn btn-secondary" onClick={onClose}>Annuler</button>
      <button type="button" className="btn btn-primary" disabled={pending || disabled} onClick={onSave}>{pending ? 'Enregistrement…' : label}</button>
    </div>
  )
}

function StatutModal({ a, cible, onClose, onSaved }: ModalProps & { cible: AttachementStatut }) {
  const [commentaire, setCommentaire] = useState('')
  const m = useMutation({
    mutationFn: () => facturationApi.statutAttachement(a.id, { statut: cible, commentaire: commentaire.trim() || null }),
    onSuccess: (f) => { onSaved(f); onClose() },
  })
  return (
    <Modal title={`Statut : ${ATTACHEMENT_STATUT_LABELS[a.statut]} → ${ATTACHEMENT_STATUT_LABELS[cible]}`} onClose={onClose}>
      <label className="form-group">
        Commentaire
        <textarea rows={3} value={commentaire} maxLength={2000} onChange={(e) => setCommentaire(e.target.value)} placeholder="Facultatif — conservé dans l’historique" />
      </label>
      {m.error ? <p className="error">{(m.error as Error).message}</p> : null}
      <Actions onClose={onClose} onSave={() => m.mutate()} pending={m.isPending} label="Confirmer" />
    </Modal>
  )
}

function EnteteModal({ a, onClose, onSaved }: ModalProps) {
  const [contact, setContact] = useState<string>(a.interlocuteur ? String(a.interlocuteur.id) : '')
  const [agent, setAgent] = useState<string>(a.agent ? String(a.agent.id) : '')
  const [notes, setNotes] = useState(a.notes ?? '')
  const [commentaire, setCommentaire] = useState('')
  const m = useMutation({
    mutationFn: () => facturationApi.modifierAttachement(a.id, {
      contact_id: contact ? Number(contact) : null,
      ...(a.droits.responsable ? { agent_id: agent ? Number(agent) : null } : {}),
      notes: notes.trim() || null,
      commentaire: commentaire.trim() || null,
    }),
    onSuccess: (f) => { onSaved(f); onClose() },
  })
  return (
    <Modal title="Modifier l’attachement" onClose={onClose}>
      <label className="form-group">
        Interlocuteur
        <select value={contact} onChange={(e) => setContact(e.target.value)}>
          <option value="">—</option>
          {a.contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {a.contacts.length === 0 ? <p className="text-muted" style={{ marginTop: 0 }}>Aucun contact enregistré pour ce client.</p> : null}
      {a.droits.responsable ? (
        <label className="form-group">
          Agent chargé du suivi
          <select value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">Non affecté</option>
            {a.agents.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
      ) : null}
      <label className="form-group">
        Notes
        <input type="text" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <label className="form-group">
        Commentaire
        <textarea rows={2} value={commentaire} maxLength={2000} onChange={(e) => setCommentaire(e.target.value)} placeholder="Facultatif — conservé dans l’historique" />
      </label>
      {m.error ? <p className="error">{(m.error as Error).message}</p> : null}
      <Actions onClose={onClose} onSave={() => m.mutate()} pending={m.isPending} label="Enregistrer" />
    </Modal>
  )
}

function ReferencesModal({ a, onClose, onSaved }: ModalProps) {
  const { data, isLoading, error } = useQuery({ queryKey: ['attachement-edition', a.id], queryFn: () => facturationApi.attachementEdition(a.id) })
  const [selection, setSelection] = useState<Record<string, number[]> | null>(null)
  const [commentaire, setCommentaire] = useState('')
  const initial = useMemo(() => {
    const out: Record<string, number[]> = {}
    data?.jalons.forEach((j) => { out[jalonId(j)] = j.rapports.filter((r) => r.selected).map((r) => r.id) })
    return out
  }, [data])
  const sel = selection ?? initial
  const jalons: AttachementJalon[] = (data?.jalons ?? []).filter((j) => j.rapports.length > 0)
  const total = Object.values(sel).reduce((n, ids) => n + ids.length, 0)

  const m = useMutation({
    mutationFn: () => facturationApi.referencesAttachement(a.id, {
      commentaire: commentaire.trim() || null,
      jalons: jalons.map((j) => ({ bon_commande_id: j.bon_commande_id, jalon_key: j.jalon_key, rapport_ids: sel[jalonId(j)] ?? [] })),
    }),
    onSuccess: (f) => { onSaved(f); onClose() },
  })

  const toggle = (k: string, rid: number) => {
    const cur = sel[k] ?? []
    setSelection({ ...sel, [k]: cur.includes(rid) ? cur.filter((x) => x !== rid) : [...cur, rid] })
  }

  return (
    <Modal title={`Références de l’attachement ${a.numero}`} onClose={onClose} size="wide">
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>
            Cochez ou décochez les références par jalon : la quantité de chaque jalon est recalculée (1 référence = 1 unité).
          </p>
          {jalons.map((j) => {
            const k = jalonId(j)
            const ids = sel[k] ?? []
            return (
              <div key={k} style={{ marginBottom: '1rem' }}>
                <div style={{ fontWeight: 600, marginBottom: '0.35rem' }}>
                  {j.code ? <code className="code-badge" style={{ marginRight: '0.35rem' }}>{j.code}</code> : null}
                  {j.label} <span className="text-muted">— {j.quote_number} · {j.bon_commande_numero} · quantité {ids.length}</span>
                </div>
                <table className="data-table data-table--compact">
                  <tbody>
                    {j.rapports.map((r) => {
                      const st = rapportBcStatutBadgeProps(r.statut)
                      return (
                        <tr key={r.id} style={r.selectable ? undefined : { opacity: 0.6 }}>
                          <td style={{ width: 32 }}>
                            <input type="checkbox" disabled={!r.selectable} checked={ids.includes(r.id)} onChange={() => toggle(k, r.id)} aria-label={`Sélectionner ${r.reference_rapport ?? r.numero}`} />
                          </td>
                          <td>
                            <code className="code-badge">{r.reference_rapport ?? r.numero}</code>
                            {r.motif ? <div className="text-muted" style={{ fontSize: '0.72rem' }}>{r.motif}</div> : null}
                          </td>
                          <td>{r.titre ?? '—'}</td>
                          <td>{r.numero_pv ?? '—'}</td>
                          <td><StatusBadge variant={st.variant} size="sm">{st.label}</StatusBadge></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )
          })}
          <label className="form-group">
            Commentaire
            <textarea rows={2} value={commentaire} maxLength={2000} onChange={(e) => setCommentaire(e.target.value)} placeholder="Facultatif — conservé dans l’historique" />
          </label>
          {m.error ? <p className="error">{(m.error as Error).message}</p> : null}
          <Actions onClose={onClose} onSave={() => m.mutate()} pending={m.isPending} label={`Enregistrer (${total} référence${total > 1 ? 's' : ''})`} disabled={total === 0} />
        </>
      )}
    </Modal>
  )
}

function SimulationModal({ a, onClose }: { a: AttachementFiche; onClose: () => void }) {
  return (
    <Modal title={`Simulation de facture — ${a.numero}`} onClose={onClose} size="wide">
      <p className="muted" style={{ marginTop: 0 }}>Aperçu indicatif : aucune facture n’est créée.</p>
      <div className="table-wrap">
        <table className="data-table data-table--compact">
          <thead>
            <tr>
              <th>Jalon</th>
              <th className="data-table__num">Quantité</th>
              <th className="data-table__num">PU HT</th>
              <th className="data-table__num">Montant HT</th>
              <th className="data-table__num">TVA</th>
              <th className="data-table__num">Montant TVA</th>
              <th className="data-table__num">Montant TTC</th>
            </tr>
          </thead>
          <tbody>
            {a.jalons.map((j) => (
              <tr key={jalonId(j)}>
                <td>{j.label}<div className="text-muted" style={{ fontSize: '0.75rem' }}>{j.bon_commande_numero}</div></td>
                <td className="data-table__num">{j.quantite}</td>
                <td className="data-table__num">{j.prix_unitaire_ht !== null ? formatMoney(j.prix_unitaire_ht) : '—'}</td>
                <td className="data-table__num">{formatMoney(j.montant_ht)}</td>
                <td className="data-table__num">{j.tva_rate} %</td>
                <td className="data-table__num">{formatMoney(j.montant_tva)}</td>
                <td className="data-table__num">{formatMoney(j.montant_ttc)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}><strong>Total</strong></td>
              <td className="data-table__num"><strong>{formatMoney(a.montant_ht)}</strong></td>
              <td />
              <td className="data-table__num">{formatMoney(a.montant_tva)}</td>
              <td className="data-table__num"><strong>{formatMoney(a.montant_ttc)}</strong></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  )
}
