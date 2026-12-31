import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clientsApi, recouvrementApi, type RecouvrementListe } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import Modal from '../../components/Modal'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { formatAppDate } from '../../lib/appLocale'
import RecouvrementTabs, { dh } from './RecouvrementTabs'

const nombre = (v: string) => { const n = Number(String(v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const today = () => new Date().toISOString().slice(0, 10)
const VIDE = { client_id: '', date_reglement: today(), date_echeance: '', reference: '', mode: 'cheque', banque: '', rib: '', beneficiaire: '', montant: '' }

/** Module « Règlement » : un règlement saisi une fois, réparti sur une ou plusieurs factures non soldées du client. */
export default function ReglementsClientsPage() {
  const qc = useQueryClient()
  const [f, setF] = useState(VIDE)
  const [montants, setMontants] = useState<Record<number, string>>({})
  const [saisie, setSaisie] = useState(false)
  const [listes, setListes] = useState(false)
  const [message, setMessage] = useState('')
  const { data: options } = useQuery({ queryKey: ['recouvrement', 'options'], queryFn: recouvrementApi.options })
  const { data: clients } = useQuery({ queryKey: ['clients', 'reglements'], queryFn: () => clientsApi.options() })
  const { data: historique, isLoading } = useQuery({ queryKey: ['recouvrement', 'encaissements'], queryFn: () => recouvrementApi.encaissements() })
  const { data: aRegler } = useQuery({ queryKey: ['recouvrement', 'a-regler', f.client_id], queryFn: () => recouvrementApi.aRegler(Number(f.client_id)), enabled: saisie && f.client_id !== '' })
  const clientOptions = useMemo(() => {
    const rows = (Array.isArray(clients) ? clients : (clients as { data?: Array<{ id: number; name: string }> } | undefined)?.data) ?? []
    return rows.map((c) => ({ id: String(c.id), label: c.name }))
  }, [clients])
  const factures = aRegler?.data ?? []
  const montant = nombre(f.montant)
  const affecte = Math.round(factures.reduce((t, x) => t + nombre(montants[x.id] ?? ''), 0) * 100) / 100
  const depassements = factures.filter((x) => nombre(montants[x.id] ?? '') > x.reste + 0.004)
  const ecart = Math.round((montant - affecte) * 100) / 100
  const pret = f.client_id !== '' && f.date_reglement !== '' && montant > 0 && affecte > 0 && ecart === 0 && depassements.length === 0
  const set = (k: keyof typeof f, v: string) => setF((cur) => ({ ...cur, [k]: v }))
  // Répartition proposée : les factures les plus anciennes d'abord, dans la limite de leur reste à régler.
  const repartir = () => {
    let reste = montant
    const next: Record<number, string> = {}
    factures.forEach((x) => { const part = Math.min(x.reste, Math.max(0, reste)); reste = Math.round((reste - part) * 100) / 100; if (part > 0) next[x.id] = String(part) })
    setMontants(next)
  }
  const save = useMutation({
    mutationFn: () => recouvrementApi.encaisser({
      client_id: Number(f.client_id), date_reglement: f.date_reglement, date_echeance: f.date_echeance || null, reference: f.reference.trim() || null, mode: f.mode,
      banque: f.banque.trim() || null, rib: f.rib.trim() || null, beneficiaire: f.beneficiaire.trim() || null, montant,
      affectations: factures.map((x) => ({ invoice_id: x.id, montant: nombre(montants[x.id] ?? '') })).filter((l) => l.montant > 0),
    }),
    onSuccess: () => {
      setMessage(`Règlement de ${dh(montant)} enregistré : les factures, le recouvrement et l’historique sont à jour.`)
      setSaisie(false); setF(VIDE); setMontants({})
      qc.invalidateQueries({ queryKey: ['recouvrement'] })
    },
  })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Commercial' }, { label: 'Règlements' }]}
      moduleBarLabel="Commercial — Facturation et recouvrement"
      title="Règlements"
      subtitle="Une seule saisie met à jour le montant réglé, le reste à régler et le statut de recouvrement de chaque facture."
      actions={(
        <>
          {options?.responsable ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => setListes(true)}>Banques et RIB</button> : null}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setSaisie(true); setMessage('') }}>Nouveau règlement</button>
        </>
      )}
    >
      <RecouvrementTabs />
      {message ? <p className="beton-message" role="status">{message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead><tr><th>N°</th><th>Date</th><th>Échéance</th><th>Client</th><th>Référence</th><th>Mode</th><th>Banque</th><th>RIB</th><th>Bénéficiaire</th><th className="data-table__num">Montant</th><th>Factures réglées</th></tr></thead>
              <tbody>
                {(historique?.data ?? []).length === 0 ? (
                  <tr><td colSpan={11} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun règlement saisi.</td></tr>
                ) : (historique?.data ?? []).map((e) => (
                  <tr key={e.id}>
                    <td><span className="code-badge">{e.numero}</span></td>
                    <td>{e.date_reglement ? formatAppDate(e.date_reglement) : '—'}</td>
                    <td>{e.date_echeance ? formatAppDate(e.date_echeance) : '—'}</td>
                    <td>{e.client ?? '—'}</td><td>{e.reference ?? '—'}</td><td>{e.mode_label}</td><td>{e.banque ?? '—'}</td><td>{e.rib ?? '—'}</td><td>{e.beneficiaire ?? '—'}</td>
                    <td className="data-table__num"><strong>{dh(e.montant)}</strong></td>
                    <td>{e.affectations.map((a) => `${a.facture ?? '—'} : ${dh(a.montant)}`).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {saisie ? (
        <Modal title="Nouveau règlement" onClose={() => setSaisie(false)} size="xl">
          {save.error ? <p className="error" role="alert">{(save.error as Error).message}</p> : null}
          <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
            <label className="form-group">Client *<SearchableSelect options={clientOptions} value={f.client_id} onChange={(v) => { set('client_id', v ? String(v) : ''); setMontants({}) }} placeholder="Choisir un client" emptyLabel="—" /></label>
            <label className="form-group">Date du règlement *<input type="date" value={f.date_reglement} onChange={(e) => set('date_reglement', e.target.value)} /></label>
            <label className="form-group">Date d’échéance<input type="date" value={f.date_echeance} onChange={(e) => set('date_echeance', e.target.value)} /></label>
            <label className="form-group">Référence du règlement<input value={f.reference} maxLength={120} placeholder="N° de chèque, d’effet, de virement" onChange={(e) => set('reference', e.target.value)} /></label>
            <label className="form-group">Mode de règlement *
              <select value={f.mode} onChange={(e) => set('mode', e.target.value)}>{(options?.modes ?? []).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
            </label>
            <label className="form-group">Banque
              <input list="reglement-banques" value={f.banque} maxLength={120} onChange={(e) => set('banque', e.target.value)} />
              <datalist id="reglement-banques">{(options?.banques ?? []).map((b) => <option key={b} value={b} />)}</datalist>
            </label>
            <label className="form-group">RIB
              <input list="reglement-ribs" value={f.rib} maxLength={120} onChange={(e) => set('rib', e.target.value)} />
              <datalist id="reglement-ribs">{(options?.ribs ?? []).map((r) => <option key={r} value={r} />)}</datalist>
            </label>
            <label className="form-group">Bénéficiaire<input value={f.beneficiaire} maxLength={160} onChange={(e) => set('beneficiaire', e.target.value)} /></label>
            <label className="form-group">Montant du règlement *<input inputMode="decimal" value={f.montant} onChange={(e) => set('montant', e.target.value)} /></label>
          </div>
          <h4 style={{ margin: '0.5rem 0 0.35rem' }}>Factures à régler</h4>
          {!f.client_id ? <p className="muted">Choisissez le client : ses factures non réglées ou réglées en partie s’affichent ici.</p>
            : factures.length === 0 ? <p className="muted">Ce client n’a aucune facture restant à régler.</p> : (
              <>
                <div className="crud-actions" style={{ marginBottom: '0.4rem' }}><button type="button" className="btn btn-secondary btn-sm" disabled={montant <= 0} onClick={repartir}>Répartir sur les plus anciennes</button></div>
                <div className="table-wrap">
                  <table className="data-table data-table--compact">
                    <thead><tr><th>N° facture</th><th>Date</th><th className="data-table__num">Montant TTC</th><th className="data-table__num">Déjà réglé</th><th className="data-table__num">Reste à régler</th><th className="data-table__num">Montant à régler</th></tr></thead>
                    <tbody>
                      {factures.map((x) => {
                        const trop = nombre(montants[x.id] ?? '') > x.reste + 0.004
                        return (
                          <tr key={x.id}>
                            <td><span className="code-badge">{x.numero}</span></td><td>{x.date ? formatAppDate(x.date) : '—'}</td>
                            <td className="data-table__num">{dh(x.montant_ttc)}</td><td className="data-table__num">{dh(x.montant_regle)}</td><td className="data-table__num">{dh(x.reste)}</td>
                            <td className="data-table__num"><input className="beton-grid__input" inputMode="decimal" aria-label={`Montant à régler — ${x.numero}`} aria-invalid={trop} value={montants[x.id] ?? ''} onChange={(e) => setMontants((cur) => ({ ...cur, [x.id]: e.target.value }))} /></td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot><tr><td colSpan={5} style={{ textAlign: 'right' }}><strong>Total affecté</strong></td><td className="data-table__num"><strong>{dh(affecte)}</strong></td></tr></tfoot>
                  </table>
                </div>
                {depassements.length ? <p className="error" role="alert">Le montant affecté dépasse le reste à régler : {depassements.map((x) => x.numero).join(', ')}.</p> : null}
                {montant > 0 && ecart !== 0 ? <p className="error" role="alert">{ecart > 0 ? `Il reste ${dh(ecart)} à affecter` : `Le total affecté dépasse le règlement de ${dh(-ecart)}`} : le total affecté doit être égal au montant du règlement.</p> : null}
              </>
            )}
          <div className="crud-actions" style={{ justifyContent: 'flex-end', marginTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSaisie(false)}>Annuler</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={!pret || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Validation…' : 'Valider le règlement'}</button>
          </div>
        </Modal>
      ) : null}
      {listes ? <ListesModal onClose={() => setListes(false)} /> : null}
    </ModuleEntityShell>
  )
}

function ListesModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['recouvrement', 'listes'], queryFn: recouvrementApi.listes })
  const [type, setType] = useState<'banque' | 'rib'>('banque')
  const [libelle, setLibelle] = useState('')
  const maj = () => qc.invalidateQueries({ queryKey: ['recouvrement'] })
  const creer = useMutation({ mutationFn: () => recouvrementApi.creerListe({ type, libelle: libelle.trim() }), onSuccess: () => { setLibelle(''); maj() } })
  const basculer = useMutation({ mutationFn: (l: RecouvrementListe) => recouvrementApi.modifierListe(l.id, { libelle: l.libelle, actif: !l.actif }), onSuccess: maj })
  return (
    <Modal title="Banques et RIB proposés" onClose={onClose}>
      {creer.error ? <p className="error" role="alert">{(creer.error as Error).message}</p> : null}
      <div className="crud-actions" style={{ alignItems: 'end' }}>
        <label className="form-group" style={{ margin: 0 }}>Liste<select value={type} onChange={(e) => setType(e.target.value as 'banque' | 'rib')}><option value="banque">Banque</option><option value="rib">RIB</option></select></label>
        <label className="form-group" style={{ margin: 0, flex: 1 }}>Valeur<input value={libelle} maxLength={160} onChange={(e) => setLibelle(e.target.value)} /></label>
        <button type="button" className="btn btn-primary btn-sm" disabled={!libelle.trim() || creer.isPending} onClick={() => creer.mutate()}>Ajouter</button>
      </div>
      <table className="data-table data-table--compact" style={{ marginTop: '0.75rem' }}>
        <thead><tr><th>Liste</th><th>Valeur</th><th>État</th><th aria-label="Actions" /></tr></thead>
        <tbody>
          {(data?.data ?? []).length === 0 ? <tr><td colSpan={4} className="muted" style={{ textAlign: 'center' }}>Aucune valeur : la saisie reste libre.</td></tr>
            : (data?.data ?? []).map((l) => (
              <tr key={l.id} style={l.actif ? undefined : { opacity: 0.55 }}>
                <td>{l.type === 'banque' ? 'Banque' : 'RIB'}</td><td>{l.libelle}</td><td>{l.actif ? 'Proposée' : 'Masquée'}</td>
                <td className="data-table__actions"><button type="button" className="btn btn-secondary btn-sm" disabled={basculer.isPending} onClick={() => basculer.mutate(l)}>{l.actif ? 'Masquer' : 'Proposer'}</button></td>
              </tr>
            ))}
        </tbody>
      </table>
    </Modal>
  )
}
