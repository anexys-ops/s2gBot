import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { commercialOfferingsApi, type CommercialOffering } from '../../api/client'
import Modal from '../Modal'
import { formatAppDate } from '../../lib/appLocale'
import StatusBadge, { stockMovementKindBadgeProps } from '../ds/StatusBadge'

const fmt = (v: string | number) => {
  const n = Number(v)
  return Number.isInteger(n) ? String(n) : n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })
}

/** Historique des mouvements d'un produit suivi en stock ; saisie d'entrée / sortie / inventaire pour l'admin. */
export default function StockMovementsModal({
  offering,
  isAdmin,
  onClose,
}: {
  offering: CommercialOffering
  isAdmin: boolean
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [kind, setKind] = useState<'entree' | 'sortie' | 'ajustement'>('entree')
  const [quantity, setQuantity] = useState('')
  const [notes, setNotes] = useState('')
  const [stock, setStock] = useState(Number(offering.stock_quantity))

  const movements = useQuery({
    queryKey: ['stock-movements', offering.id],
    queryFn: () => commercialOfferingsApi.stockMovements(offering.id),
  })
  const add = useMutation({
    mutationFn: () =>
      commercialOfferingsApi.addStockMovement(offering.id, {
        kind,
        quantity: Number(quantity.replace(',', '.')),
        notes: notes.trim() || null,
      }),
    onSuccess: (res) => {
      setStock(Number(res.offering.stock_quantity))
      setQuantity('')
      setNotes('')
      void qc.invalidateQueries({ queryKey: ['stock-movements', offering.id] })
      void qc.invalidateQueries({ queryKey: ['commercial-offerings'] })
      void qc.invalidateQueries({ queryKey: ['materiel-stocks'] })
    },
  })
  const qtyValid = quantity.trim() !== '' && Number(quantity.replace(',', '.')) >= 0

  return (
    <Modal title={`Stock — ${offering.name}`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>
        Stock actuel : <strong>{fmt(stock)}</strong> {offering.unit ?? ''}
      </p>
      {!offering.track_stock ? <p className="text-muted">Ce produit n’est pas suivi en stock.</p> : null}

      {isAdmin && offering.track_stock ? (
        <form
          className="equipment-calibration-form equipment-calibration-form--bare"
          onSubmit={(e) => {
            e.preventDefault()
            if (qtyValid) add.mutate()
          }}
        >
          <label>Mouvement
            <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="entree">Entrée (réception fournisseur)</option>
              <option value="sortie">Sortie manuelle</option>
              <option value="ajustement">Inventaire (stock compté)</option>
            </select>
          </label>
          <label>{kind === 'ajustement' ? 'Stock compté' : 'Quantité'}
            <input inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </label>
          <label className="equipment-calibration-form__wide">Commentaire
            <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <div className="equipment-calibration-form__wide">
            <button type="submit" className="btn btn-primary btn-sm" disabled={!qtyValid || add.isPending}>
              {add.isPending ? 'Enregistrement…' : 'Enregistrer le mouvement'}
            </button>
          </div>
          {add.isError ? <p className="error equipment-calibration-form__wide">{(add.error as Error).message}</p> : null}
        </form>
      ) : null}

      {movements.isLoading ? <p className="text-muted">Chargement…</p> : null}
      {movements.data && movements.data.length === 0 ? <p className="text-muted">Aucun mouvement enregistré.</p> : null}
      {movements.data && movements.data.length > 0 ? (
        <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Date</th><th>Mouvement</th><th>Quantité</th><th>Stock après</th><th>Origine</th><th>Par</th></tr>
          </thead>
          <tbody>
            {movements.data.map((m) => {
              const q = Number(m.quantity)
              const bl = m.bon_livraison_ligne?.bon_livraison
              return (
                <tr key={m.id}>
                  <td>{formatAppDate(m.created_at)}</td>
                  <td>
                    <StatusBadge variant={stockMovementKindBadgeProps(m.kind).variant} size="sm">
                      {stockMovementKindBadgeProps(m.kind).label}
                    </StatusBadge>
                  </td>
                  <td className={q < 0 ? 'stock-qty stock-qty--out' : 'stock-qty stock-qty--in'}>{q > 0 ? '+' : ''}{fmt(q)}</td>
                  <td>{fmt(m.stock_after)}</td>
                  <td>
                    {bl ? <Link to={`/bons-livraison/${bl.id}`} className="link-inline">{bl.numero}</Link> : m.notes || '—'}
                  </td>
                  <td>{m.user?.name ?? '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
      ) : null}
    </Modal>
  )
}
