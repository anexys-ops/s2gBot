import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { recouvrementApi, type FactureSuivi, type FactureSuiviPayload } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import Modal from '../../components/Modal'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { formatAppDate } from '../../lib/appLocale'
import RecouvrementTabs, { dh } from './RecouvrementTabs'

type Mode = 'factures' | 'recouvrement'

/**
 * Fenêtre « Factures » (toutes les factures, bouton Modifier) et fenêtre « Recouvrement »
 * (factures envoyées, affectées par le responsable à un chargé de recouvrement).
 */
export default function FacturesSuiviPage({ mode = 'factures' }: { mode?: Mode }) {
  const qc = useQueryClient()
  const recouvrement = mode === 'recouvrement'
  const [f, setF] = useState({ client_id: '', numero: '', chantier: '', du: '', au: '', suivi: '', reglement: '', agent_id: '', charge_id: '' })
  const [edition, setEdition] = useState<FactureSuivi | null>(null)
  const [selection, setSelection] = useState<number[]>([])
  const [charge, setCharge] = useState('')
  const { data: options } = useQuery({ queryKey: ['recouvrement', 'options'], queryFn: recouvrementApi.options })
  // Le client se filtre à l'écran pour garder la liste complète des clients dans le sélecteur.
  const params = { numero: f.numero, chantier: f.chantier, du: f.du, au: f.au, suivi: f.suivi, reglement: f.reglement, agent_id: f.agent_id, charge_id: f.charge_id }
  const { data, isLoading, error } = useQuery({ queryKey: ['recouvrement', mode, params], queryFn: () => (recouvrement ? recouvrementApi.recouvrement(params) : recouvrementApi.factures(params)) })
  const all = useMemo(() => data?.data ?? [], [data])
  const clients = useMemo(() => {
    const map = new Map<number, string>()
    all.forEach((r) => { if (r.client) map.set(r.client.id, r.client.name) })
    return [...map.entries()].map(([id, label]) => ({ id: String(id), label })).sort((a, b) => a.label.localeCompare(b.label))
  }, [all])
  const rows = all.filter((r) => !f.client_id || String(r.client?.id) === f.client_id)
  const agent = (id: number | null) => (options?.agents ?? []).find((a) => a.id === id)?.name ?? '—'
  const responsable = options?.responsable ?? false
  const choisis = selection.filter((id) => rows.some((r) => r.id === id))
  const affecter = useMutation({
    mutationFn: () => recouvrementApi.affecter(choisis, charge ? Number(charge) : null),
    onSuccess: () => { setSelection([]); qc.invalidateQueries({ queryKey: ['recouvrement'] }) },
  })
  const totaux = rows.reduce((t, r) => ({ ttc: t.ttc + r.montant_ttc, regle: t.regle + r.montant_regle, reste: t.reste + r.reste }), { ttc: 0, regle: 0, reste: 0 })
  const set = (k: keyof typeof f, v: string) => setF((cur) => ({ ...cur, [k]: v }))
  const colonnes = (recouvrement && responsable ? 1 : 0) + 16

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Commercial' }, { label: recouvrement ? 'Recouvrement' : 'Factures' }]}
      moduleBarLabel="Commercial — Facturation et recouvrement"
      title={recouvrement ? 'Recouvrement' : 'Factures'}
      subtitle={recouvrement
        ? (responsable ? 'Factures envoyées. Affectez-les aux chargés de recouvrement : chacun ne voit que les siennes.' : 'Les factures envoyées qui vous sont affectées.')
        : 'Suivi des factures : Initiée, Validée, Envoyée, Accusé. Une facture envoyée passe automatiquement au recouvrement.'}
      actions={<Link to="/reglements-clients" className="btn btn-primary btn-sm">Saisir un règlement</Link>}
    >
      <RecouvrementTabs />
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '0.85rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <label className="form-group">Client<SearchableSelect options={clients} value={f.client_id} onChange={(v) => set('client_id', v ? String(v) : '')} placeholder="Tous les clients" emptyLabel="Tous les clients" /></label>
          <label className="form-group">Chantier<input type="search" value={f.chantier} onChange={(e) => set('chantier', e.target.value)} /></label>
          <label className="form-group">N° facture<input type="search" value={f.numero} onChange={(e) => set('numero', e.target.value)} /></label>
          <label className="form-group">Facturée du<input type="date" value={f.du} onChange={(e) => set('du', e.target.value)} /></label>
          <label className="form-group">au<input type="date" value={f.au} onChange={(e) => set('au', e.target.value)} /></label>
          {!recouvrement ? (
            <label className="form-group">Statut de suivi
              <select value={f.suivi} onChange={(e) => set('suivi', e.target.value)}><option value="">Tous</option>{(options?.suivi ?? []).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
            </label>
          ) : null}
          <label className="form-group">Règlement
            <select value={f.reglement} onChange={(e) => set('reglement', e.target.value)}><option value="">Tous</option>{(options?.reglement ?? []).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
          </label>
          {recouvrement && responsable ? (
            <label className="form-group">Chargé de recouvrement
              <select value={f.charge_id} onChange={(e) => set('charge_id', e.target.value)}><option value="">Tous</option>{(options?.agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            </label>
          ) : null}
          {!recouvrement ? (
            <label className="form-group">Agent de suivi
              <select value={f.agent_id} onChange={(e) => set('agent_id', e.target.value)}><option value="">Tous</option>{(options?.agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            </label>
          ) : null}
        </div>
      </section>
      {recouvrement && responsable ? (
        <section className="card" style={{ padding: '0.6rem 1rem', marginBottom: '0.85rem' }}>
          <div className="crud-actions" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
            <label className="form-group" style={{ margin: 0, minWidth: '16rem' }}>Affecter la sélection à
              <select value={charge} onChange={(e) => setCharge(e.target.value)}><option value="">— personne (retirer l’affectation)</option>{(options?.agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            </label>
            <button type="button" className="btn btn-primary btn-sm" disabled={affecter.isPending || choisis.length === 0} onClick={() => affecter.mutate()}>{affecter.isPending ? 'Affectation…' : `Affecter${choisis.length ? ` (${choisis.length})` : ''}`}</button>
          </div>
          {affecter.error ? <p className="error" role="alert">{(affecter.error as Error).message}</p> : null}
        </section>
      ) : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  {recouvrement && responsable ? <th><input type="checkbox" aria-label="Tout sélectionner" checked={rows.length > 0 && choisis.length === rows.length} onChange={(e) => setSelection(e.target.checked ? rows.map((r) => r.id) : [])} /></th> : null}
                  <th>N° facture</th><th>Date</th><th>Client</th><th>Chantier</th><th>Dossier</th><th>BC</th><th>Attachement</th>
                  <th className="data-table__num">HT</th><th className="data-table__num">TVA</th><th className="data-table__num">TTC</th>
                  <th>Suivi</th><th>Envoi</th><th>Accusé</th>
                  <th className="data-table__num">Réglé</th><th className="data-table__num">Reste</th><th>Règlement</th><th>{recouvrement ? 'Chargé' : 'Agent'}</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={colonnes + 2} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>{recouvrement ? 'Aucune facture envoyée à recouvrer pour ces critères.' : 'Aucune facture pour ces critères.'}</td></tr>
                ) : rows.map((r) => (
                  <tr key={r.id}>
                    {recouvrement && responsable ? <td><input type="checkbox" aria-label={`Sélectionner la facture ${r.numero}`} checked={selection.includes(r.id)} onChange={() => setSelection((cur) => (cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id]))} /></td> : null}
                    <td><Link to={`/factures/${r.id}/editer`} className="code-badge">{r.numero}</Link></td>
                    <td>{r.date ? formatAppDate(r.date) : '—'}</td>
                    <td>{r.client?.name ?? '—'}</td>
                    <td>{r.chantier ?? '—'}</td>
                    <td>{r.dossiers ?? '—'}</td>
                    <td>{r.bons_commande ?? '—'}</td>
                    <td>{r.attachements ?? '—'}</td>
                    <td className="data-table__num">{dh(r.montant_ht)}</td>
                    <td className="data-table__num">{dh(r.tva)}</td>
                    <td className="data-table__num"><strong>{dh(r.montant_ttc)}</strong></td>
                    <td>{r.suivi_label}</td>
                    <td>{r.date_envoi ? formatAppDate(r.date_envoi) : '—'}</td>
                    <td>{r.date_accuse ? formatAppDate(r.date_accuse) : '—'}</td>
                    <td className="data-table__num">{dh(r.montant_regle)}</td>
                    <td className="data-table__num">{dh(r.reste)}</td>
                    <td>{r.reglement_label}</td>
                    <td>{agent(recouvrement ? r.charge_recouvrement_id : r.agent_suivi_id)}</td>
                    <td className="data-table__actions"><button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdition(r)}>Modifier</button></td>
                  </tr>
                ))}
              </tbody>
              {rows.length > 0 ? (
                <tfoot>
                  <tr>
                    <td colSpan={(recouvrement && responsable ? 1 : 0) + 9} style={{ textAlign: 'right' }}><strong>Total ({rows.length} facture{rows.length > 1 ? 's' : ''})</strong></td>
                    <td className="data-table__num"><strong>{dh(totaux.ttc)}</strong></td><td colSpan={3} />
                    <td className="data-table__num"><strong>{dh(totaux.regle)}</strong></td><td className="data-table__num"><strong>{dh(totaux.reste)}</strong></td><td colSpan={3} />
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </section>
      )}
      {edition ? <FactureModal facture={edition} responsable={responsable} onClose={() => setEdition(null)} /> : null}
    </ModuleEntityShell>
  )
}

function FactureModal({ facture, responsable, onClose }: { facture: FactureSuivi; responsable: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: options } = useQuery({ queryKey: ['recouvrement', 'options'], queryFn: recouvrementApi.options })
  const { data: detail } = useQuery({ queryKey: ['recouvrement', 'facture', facture.id], queryFn: () => recouvrementApi.facture(facture.id) })
  const [v, setV] = useState({
    suivi: facture.suivi, date_envoi: facture.date_envoi ?? '', date_accuse: facture.date_accuse ?? '', agent: facture.agent_suivi_id ? String(facture.agent_suivi_id) : '',
    charge: facture.charge_recouvrement_id ? String(facture.charge_recouvrement_id) : '', rib: facture.rib ?? '', modalites: facture.modalites_paiement ?? '',
    transmis: facture.transmis_par ?? '', adresse: facture.adresse_facturation ?? '',
  })
  const envoyee = v.suivi === 'envoyee' || v.suivi === 'accuse'
  const save = useMutation({
    mutationFn: () => {
      const payload: FactureSuiviPayload = {
        suivi: v.suivi, agent_suivi_id: v.agent ? Number(v.agent) : null, rib: v.rib, modalites_paiement: v.modalites, transmis_par: v.transmis,
        ...(v.adresse !== (facture.adresse_facturation ?? '') ? { adresse_facturation_libre: v.adresse } : {}),
        ...(envoyee ? { date_envoi: v.date_envoi || null } : {}),
        ...(v.suivi === 'accuse' ? { date_accuse: v.date_accuse || null } : {}),
        ...(responsable && v.charge !== (facture.charge_recouvrement_id ? String(facture.charge_recouvrement_id) : '') ? { charge_recouvrement_id: v.charge ? Number(v.charge) : null } : {}),
      }
      return recouvrementApi.modifier(facture.id, payload)
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['recouvrement'] }); onClose() },
  })
  const set = (k: keyof typeof v, val: string) => setV((cur) => ({ ...cur, [k]: val }))

  return (
    <Modal title={`Facture ${facture.numero} — ${facture.client?.name ?? ''}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>TTC {dh(facture.montant_ttc)} · réglé {dh(facture.montant_regle)} · reste {dh(facture.reste)} — {facture.reglement_label}</p>
      {save.error ? <p className="error" role="alert">{(save.error as Error).message}</p> : null}
      <div className="form-grid-2">
        <label className="form-group">Statut de suivi
          <select value={v.suivi} onChange={(e) => set('suivi', e.target.value)}>{(options?.suivi ?? []).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        </label>
        <label className="form-group">Agent de suivi
          <select value={v.agent} onChange={(e) => set('agent', e.target.value)}><option value="">—</option>{(options?.agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </label>
        <label className="form-group">Date d’envoi<input type="date" value={v.date_envoi} disabled={!envoyee} onChange={(e) => set('date_envoi', e.target.value)} /></label>
        <label className="form-group">Date d’accusé<input type="date" value={v.date_accuse} disabled={v.suivi !== 'accuse'} onChange={(e) => set('date_accuse', e.target.value)} /></label>
        <label className="form-group">RIB
          <input list="recouvrement-ribs" value={v.rib} maxLength={120} onChange={(e) => set('rib', e.target.value)} />
          <datalist id="recouvrement-ribs">{(options?.ribs ?? []).map((r) => <option key={r} value={r} />)}</datalist>
        </label>
        <label className="form-group">Modalités de paiement<input value={v.modalites} maxLength={160} onChange={(e) => set('modalites', e.target.value)} /></label>
        <label className="form-group">Transmis par<input value={v.transmis} maxLength={120} onChange={(e) => set('transmis', e.target.value)} /></label>
        {responsable ? (
          <label className="form-group">Chargé de recouvrement
            <select value={v.charge} onChange={(e) => set('charge', e.target.value)}><option value="">—</option>{(options?.agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          </label>
        ) : null}
      </div>
      <label className="form-group">Adresse de facturation<input value={v.adresse} maxLength={500} onChange={(e) => set('adresse', e.target.value)} /></label>
      {v.suivi === 'envoyee' && facture.suivi !== 'envoyee' && facture.suivi !== 'accuse' ? <p className="muted" style={{ fontSize: '0.85rem' }}>À l’enregistrement, la facture entrera dans le recouvrement.</p> : null}
      {detail?.reglements?.length ? (
        <>
          <h4 style={{ margin: '0.75rem 0 0.35rem' }}>Règlements reçus</h4>
          <table className="data-table data-table--compact">
            <thead><tr><th>Date</th><th>Règlement</th><th>Référence</th><th>Mode</th><th className="data-table__num">Montant affecté</th></tr></thead>
            <tbody>{detail.reglements.map((r) => <tr key={r.id}><td>{formatAppDate(r.date)}</td><td>{r.encaissement ?? r.numero}</td><td>{r.reference ?? '—'}</td><td>{(options?.modes ?? []).find((m) => m.value === r.mode)?.label ?? r.mode}</td><td className="data-table__num">{dh(r.montant)}</td></tr>)}</tbody>
          </table>
        </>
      ) : null}
      <div className="crud-actions" style={{ justifyContent: 'flex-end', marginTop: '0.75rem' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Annuler</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </Modal>
  )
}
