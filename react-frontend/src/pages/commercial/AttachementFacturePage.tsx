import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { facturationApi } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate, formatMoney } from '../../lib/appLocale'

/**
 * Module Facturation — « Transformer en facture » : attachements validés d'un même client et chantier,
 * jalons de même nom regroupés (quantités additionnées), traçabilité attachement → facture.
 */
export default function AttachementFacturePage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const ids = useMemo(
    () => (params.get('ids') ?? '').split(',').map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0),
    [params],
  )
  const [commentaire, setCommentaire] = useState('')

  const { data, isLoading, error } = useQuery({
    queryKey: ['attachements-facture', ids],
    queryFn: () => facturationApi.preparerFacture(ids),
    enabled: ids.length > 0,
  })

  const create = useMutation({
    mutationFn: () => facturationApi.facturerAttachements({ ids, commentaire: commentaire.trim() || null }),
    onSuccess: async (inv) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['attachements'] }),
        queryClient.invalidateQueries({ queryKey: ['attachement'] }),
        queryClient.invalidateQueries({ queryKey: ['facturation-rapports'] }),
        queryClient.invalidateQueries({ queryKey: ['invoices'] }),
      ])
      navigate(`/factures/${inv.id}/editer`)
    },
  })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Commercial' }, { label: 'Attachements', to: '/attachements' }, { label: 'Transformer en facture' }]}
      moduleBarLabel="Commercial — Facturation"
      title="Transformer en facture"
      subtitle="Les jalons de même nom sont regroupés et leurs quantités additionnées. Les attachements facturés passent au statut « Clôturé »."
    >
      {ids.length === 0 ? (
        <p className="muted">Sélectionnez des attachements validés dans la <Link to="/attachements">liste des attachements</Link>.</p>
      ) : null}
      {error ? (
        <div>
          <p className="error">{(error as Error).message}</p>
          <Link to="/attachements" className="btn btn-secondary btn-sm">Retour aux attachements</Link>
        </div>
      ) : null}
      {isLoading ? <p className="muted">Chargement…</p> : null}
      {data ? (
        <>
          <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <div><div className="text-muted">Client</div><strong>{data.client?.name ?? '—'}</strong></div>
              <div><div className="text-muted">Chantier</div><strong>{data.chantier?.name ?? '—'}</strong></div>
              <div>
                <div className="text-muted">Attachements ({data.attachements.length})</div>
                {data.attachements.map((a) => (
                  <div key={a.id}>
                    <Link className="link-inline" to={`/attachements/${a.id}`}>{a.numero}</Link>
                    <span className="text-muted"> · {a.date ? formatAppDate(a.date) : ''} · {formatMoney(a.montant_ht)} HT</span>
                  </div>
                ))}
              </div>
              <div>
                <div className="text-muted">Bons de commande</div>
                {[...new Map(data.attachements.flatMap((a) => a.bons_commande).map((bc) => [bc.id, bc])).values()].map((bc) => (
                  <div key={bc.id}>
                    <Link className="link-inline" to={`/bons-commande/${bc.id}`}>{bc.numero}</Link>
                    {bc.reference_bc_client ? <span className="text-muted"> · cde client {bc.reference_bc_client}</span> : null}
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="card card--flush" style={{ marginBottom: '1rem' }}>
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead>
                  <tr>
                    <th>Ligne de facture (jalon)</th>
                    <th>Attachements</th>
                    <th>Références rapport</th>
                    <th className="data-table__num">Quantité</th>
                    <th className="data-table__num">PU HT</th>
                    <th className="data-table__num">Montant HT</th>
                    <th className="data-table__num">TVA</th>
                    <th className="data-table__num">Montant TTC</th>
                  </tr>
                </thead>
                <tbody>
                  {data.lignes.map((l, i) => (
                    <tr key={i}>
                      <td>{l.label}<div className="text-muted" style={{ fontSize: '0.75rem' }}>{l.bons_commande.join(', ')}</div></td>
                      <td>{l.attachements.join(', ')}</td>
                      <td title={l.references.join(', ')}>
                        {l.references.length > 4 ? `${l.references.slice(0, 4).join(', ')} +${l.references.length - 4}` : l.references.join(', ') || '—'}
                      </td>
                      <td className="data-table__num"><strong>{l.quantite}</strong>{l.unite ? ` ${l.unite}` : ''}</td>
                      <td className="data-table__num">{formatMoney(l.prix_unitaire_ht)}</td>
                      <td className="data-table__num">{formatMoney(l.montant_ht)}</td>
                      <td className="data-table__num">{l.tva_rate} %</td>
                      <td className="data-table__num">{formatMoney(l.montant_ttc)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5}><strong>Total</strong></td>
                    <td className="data-table__num"><strong>{formatMoney(data.montant_ht)}</strong></td>
                    <td className="data-table__num">{formatMoney(data.montant_tva)}</td>
                    <td className="data-table__num"><strong>{formatMoney(data.montant_ttc)}</strong></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <label className="form-group" style={{ maxWidth: 640 }}>
            Commentaire
            <textarea rows={2} value={commentaire} maxLength={2000} onChange={(e) => setCommentaire(e.target.value)} placeholder="Facultatif — conservé dans l’historique des attachements" />
          </label>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', margin: '1rem 0' }}>
            <button type="button" className="btn btn-primary" disabled={create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? 'Création…' : 'Créer la facture (brouillon)'}
            </button>
            <Link to="/attachements" className="btn btn-secondary">Annuler</Link>
          </div>
          {create.error ? <p className="error">{(create.error as Error).message}</p> : null}
        </>
      ) : null}
    </ModuleEntityShell>
  )
}
