import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { betonApi, type BetonMesure, type BetonPv, type BetonRapport, type BetonRapportEprouvette, type BetonTypeEssai } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import { calculerBeton } from '../../lib/betonCalc'
import BetonTabs from './BetonTabs'
import BetonRapportDocument from './BetonRapportDocument'
import BetonPvFormModal from './BetonPvFormModal'
import { imprimerDocumentBeton } from './betonPrint'
import './beton-rapport.css'

const MESURES: Record<BetonTypeEssai, BetonMesure[]> = {
  compression: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'masse', 'charge'],
  convenance: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'masse', 'charge'],
  fendage: ['d1', 'h1', 'charge'],
  flexion: ['d1', 'd2', 'h1', 'charge'],
}
const ACTIONS: Record<string, string> = { validation: 'Validation', renvoi: 'Renvoi', resultats: 'Résultats corrigés', commentaire: 'Commentaire' }
const unite = (k: BetonMesure, type: BetonTypeEssai) => (k === 'masse' ? 'kg' : k === 'charge' ? (type === 'compression' || type === 'convenance' ? 'kN' : 'N') : 'mm')
const toNum = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))
type Champ = BetonMesure | 'type_rupture'

/** Contrôle de béton — rapport d'un PV pour un âge : vérification, corrections et validation à chaque étape du circuit, puis impression au statut 30. */
export default function BetonRapportPage() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const docRef = useRef<HTMLDivElement>(null)
  const [texte, setTexte] = useState('')
  const [dateEmission, setDateEmission] = useState('')
  const [qr, setQr] = useState<[string | null, string | null] | null>(null)
  const [edits, setEdits] = useState<Record<number, Partial<Record<Champ, string>>>>({})
  const [pvEdite, setPvEdite] = useState<BetonPv | null>(null)

  const { data: r, isLoading, error } = useQuery({ queryKey: ['beton', 'rapport', id], queryFn: () => betonApi.rapport(id), enabled: Number.isFinite(id) })
  const { data: options } = useQuery({ queryKey: ['beton', 'options'], queryFn: betonApi.options })
  useEffect(() => {
    if (!r) return
    setTexte(r.texte ?? '')
    setDateEmission(r.date_emission ?? '')
    setEdits({})
    // Chaque QR code contient la fonction, le nom et la date de dépôt de la signature du signataire de la page.
    const code = (texte: string | null) => (texte ? QRCode.toDataURL(texte, { margin: 0, width: 260, errorCorrectionLevel: 'M' }) : Promise.resolve(null))
    Promise.all([code(r.signataires.page1.qr), code(r.signataires.page2.qr)]).then(([a, b]) => setQr([a, b])).catch(() => setQr(null))
  }, [r])

  const appliquer = (res: BetonRapport) => { qc.setQueryData(['beton', 'rapport', id], res); qc.invalidateQueries({ queryKey: ['beton', 'rapports'] }) }
  const save = useMutation({ mutationFn: () => betonApi.modifierRapport(id, { ...(texte !== (r?.texte ?? '') ? { texte } : {}), date_emission: dateEmission || null }), onSuccess: appliquer })
  const annexe = useMutation({ mutationFn: (v: boolean) => betonApi.modifierRapport(id, { annexe: v }), onSuccess: appliquer })
  const regenerer = useMutation({ mutationFn: () => betonApi.regenererRapport(id), onSuccess: appliquer })
  const statut = useMutation({ mutationFn: (v: { vers: string; note?: string }) => betonApi.statutRapport(id, v.vers, v.note), onSuccess: appliquer })
  const corriger = useMutation({
    mutationFn: () => betonApi.corrigerResultats(id, Object.entries(edits).map(([eid, e]) => ({
      id: Number(eid),
      ...Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'type_rupture').map(([k, v]) => [k, toNum(v as string)])),
      ...(e.type_rupture !== undefined ? { type_rupture: e.type_rupture || null } : {}),
    }))),
    onSuccess: appliquer,
  })
  const ouvrirPv = useMutation({ mutationFn: () => betonApi.pv(r!.pv.id), onSuccess: setPvEdite })

  const modifie = !!r && (texte !== (r.texte ?? '') || dateEmission !== (r.date_emission ?? ''))
  const corrections = Object.keys(edits).length
  const erreur = error ?? save.error ?? annexe.error ?? regenerer.error ?? statut.error ?? corriger.error ?? ouvrirPv.error
  const d = r?.droits
  const mesures = r ? MESURES[r.type_essai] : []
  const etapes = options?.statuts_rapport ?? []
  const rang = (code: string) => etapes.findIndex((e) => e.value === code)
  const valeur = (e: BetonRapportEprouvette, k: Champ) => edits[e.id]?.[k] ?? (e[k] == null ? '' : String(e[k]))
  const setCell = (e: BetonRapportEprouvette, k: Champ, v: string) => setEdits((cur) => {
    const ligne = { ...cur[e.id], [k]: v }
    if (v === (e[k] == null ? '' : String(e[k]))) delete ligne[k]
    const next = { ...cur, [e.id]: ligne }
    if (Object.keys(ligne).length === 0) delete next[e.id]
    return next
  })
  const naviguer = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return
    const { ligne, colonne } = ev.currentTarget.dataset
    const pas = ev.key === 'ArrowDown' ? 1 : -1
    ev.preventDefault()
    // Même colonne de la ligne suivante / précédente ; les lignes verrouillées (sans case de saisie) sont sautées.
    for (let l = Number(ligne) + pas; l >= 0 && l < (r?.eprouvettes.length ?? 0); l += pas) {
      const cible = document.querySelector<HTMLInputElement>(`input[data-ligne="${l}"][data-colonne="${colonne}"]`)
      if (cible) { cible.focus(); cible.select(); return }
    }
  }
  /** Résistance recalculée au fil de la saisie, avec les mêmes formules que le serveur. */
  const enDirect = (e: BetonRapportEprouvette) => (r
    ? calculerBeton(r.type_essai, Object.fromEntries(mesures.map((k) => [k, toNum(valeur(e, k))]))).resistance
    : null)
  const passer = (vers: string) => {
    // Retour à un statut précédent : on demande le motif, repris dans l'historique.
    if (r && rang(vers) < rang(r.statut)) {
      const note = window.prompt('Motif du renvoi à un statut précédent (facultatif) :', '')
      if (note !== null) statut.mutate({ vers, note })
      return
    }
    statut.mutate({ vers })
  }

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton', to: '/beton/rapports' }, { label: r?.reference ?? 'Rapport' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title={r ? `Rapport ${r.reference}` : 'Rapport béton'}
      subtitle={r ? `${r.type_essai_label} · ${r.client ?? 'client non renseigné'} · statut ${r.statut} — ${r.statut_label}` : undefined}
      actions={(
        <>
          <Link to="/beton/rapports" className="btn btn-secondary btn-sm">Tous les rapports</Link>
          {d?.imprimer ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => imprimerDocumentBeton(docRef.current, r?.reference ?? 'Rapport béton')}>Lancer impression</button>
          ) : null}
        </>
      )}
    >
      <BetonTabs />
      {erreur ? <p className="error">{(erreur as Error).message}</p> : null}
      {isLoading || !r || !d ? <p className="muted">Chargement…</p> : (
        <>
          <section className="card beton-rapport-outils">
            <ol className="beton-circuit" aria-label="Circuit de validation du rapport">
              {etapes.map((e) => {
                const etat = e.value === r.statut ? 'courant' : rang(e.value) < rang(r.statut) ? 'fait' : 'a-venir'
                return <li key={e.value} className={`beton-circuit__etape beton-circuit__etape--${etat}`} aria-current={etat === 'courant' ? 'step' : undefined}><strong>{e.value}</strong><span>{e.label}</span></li>
              })}
            </ol>
            <p className="muted" style={{ margin: '0 0 0.6rem' }}>
              {!d.resultats && !d.traiter
                ? 'Votre groupe ne traite pas ce statut : le rapport est en consultation.'
                : d.resultats
                  ? `Vous traitez ce statut : vérifiez${d.pv ? ' le PV,' : ''} les résultats et le commentaire, puis faites passer le rapport au statut suivant.`
                  : 'Ce statut n’autorise pas la modification : le PV, les résultats et le commentaire sont verrouillés.'}
              {' '}{r.signe ? 'Les signatures sont apposées et l’impression est disponible.' : 'Le rapport reste sans signature ni impression tant que son statut n’autorise pas l’impression.'}
            </p>
            <div className="crud-actions" style={{ flexWrap: 'wrap' }}>
              {d.transitions.map((t) => {
                const avance = rang(t.code) > rang(r.statut)
                return (
                  <button key={t.code} type="button" className={`btn btn-sm ${avance ? 'btn-primary' : 'btn-secondary'}`} disabled={statut.isPending || modifie || corrections > 0}
                    title={modifie || corrections > 0 ? 'Enregistrez d’abord vos modifications' : undefined} onClick={() => passer(t.code)}>
                    {avance ? 'Valider et passer' : 'Renvoyer'} au statut {t.code} — {t.libelle}
                  </button>
                )
              })}
              {d.pv ? <button type="button" className="btn btn-secondary btn-sm" disabled={ouvrirPv.isPending || !options} onClick={() => ouvrirPv.mutate()}>Modifier le PV</button> : null}
            </div>
          </section>

          <section className="card beton-rapport-outils">
            <label className="form-group">
              Commentaire du rapport {r.texte_manuel ? <span className="muted">(corrigé à la main)</span> : <span className="muted">(automatique)</span>}
              <textarea rows={3} maxLength={3000} value={texte} disabled={!d.commentaire} onChange={(e) => setTexte(e.target.value)}
                placeholder="Aucun commentaire paramétré pour ces critères : saisissez-le ici." />
            </label>
            <div className="crud-actions" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
              <label className="form-group" style={{ margin: 0 }}>
                Date d’émission <span className="muted">(date d’essai + 1 jour par défaut)</span>
                <input type="date" value={dateEmission} disabled={!d.commentaire} onChange={(e) => setDateEmission(e.target.value)} />
              </label>
              <button type="button" className="btn btn-primary btn-sm" disabled={!modifie || save.isPending || !d.commentaire} onClick={() => save.mutate()}>
                {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
              </button>
              {r.texte_manuel && d.commentaire ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={regenerer.isPending} onClick={() => regenerer.mutate()}>Remettre le commentaire automatique</button>
              ) : null}
              <label className="pdf-layout-editor__check">
                <input type="checkbox" checked={r.annexe} disabled={!d.commentaire || annexe.isPending} onChange={(e) => annexe.mutate(e.target.checked)} /> Joindre l’annexe d’analyse (courbes et tableaux)
              </label>
            </div>
          </section>

          {d.resultats ? (
            <section className="card beton-rapport-outils">
              <h3 className="ds-form-section__title">Résultats d’écrasement — correction</h3>
              <div className="table-wrap">
                <table className="data-table data-table--compact beton-grid">
                  <thead>
                    <tr>
                      <th>N° éprouvette</th><th>Âge</th><th>Date d’essai</th>
                      {mesures.map((k) => <th key={k} className="data-table__num">{k.length === 2 ? k.toUpperCase() : k === 'masse' ? 'Masse' : 'Charge'} ({unite(k, r.type_essai)})</th>)}
                      <th>Type de rupture</th><th className="data-table__num">Résistance (MPa), en direct</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.eprouvettes.map((e, i) => (
                      <tr key={e.id}>
                        <td>{e.numero}</td><td>{e.age_label}</td><td>{e.date_essai ? formatAppDate(e.date_essai) : '—'}</td>
                        {mesures.map((k) => (
                          <td key={k} className="data-table__num">
                            {e.verrouille ? (e[k] ?? '—') : (
                              <input className="beton-grid__input" inputMode="decimal" value={valeur(e, k)} aria-label={`${k} — ${e.numero}`} data-ligne={i} data-colonne={k} onKeyDown={naviguer} onChange={(ev) => setCell(e, k, ev.target.value)} />
                            )}
                          </td>
                        ))}
                        <td>{e.verrouille ? (e.type_rupture ?? '—') : <input className="beton-grid__text" value={valeur(e, 'type_rupture')} aria-label={`Type de rupture — ${e.numero}`} data-ligne={i} data-colonne="type_rupture" onKeyDown={naviguer} onChange={(ev) => setCell(e, 'type_rupture', ev.target.value)} />}</td>
                        <td className="data-table__num beton-grid__calc beton-grid__calc--main">
                          {e.verrouille ? `${e.resistance ?? '—'} 🔒` : (enDirect(e) ?? '—')}
                          {!e.verrouille && edits[e.id] && enDirect(e) !== e.resistance ? <span className="muted"> (avant : {e.resistance ?? '—'})</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="crud-actions" style={{ marginTop: '0.5rem' }}>
                <button type="button" className="btn btn-primary btn-sm" disabled={corrections === 0 || corriger.isPending} onClick={() => corriger.mutate()}>
                  {corriger.isPending ? 'Enregistrement…' : `Enregistrer les corrections (${corrections})`}
                </button>
                <span className="muted">La résistance se recalcule pendant la saisie. À l’enregistrement, la moyenne et le commentaire automatique sont refaits et la correction est tracée dans l’historique. Flèches ↑ et ↓ : même colonne, ligne voisine.</span>
              </div>
            </section>
          ) : null}

          <div className="beton-rapport-apercu">
            <BetonRapportDocument ref={docRef} r={r} qr={qr} />
          </div>

          {r.historique.length > 0 ? (
            <section className="card beton-rapport-outils">
              <h3 className="ds-form-section__title">Historique du rapport</h3>
              <ul className="beton-commentaires">
                {r.historique.map((h) => (
                  <li key={h.id}>
                    <strong>{ACTIONS[h.action] ?? h.action}{h.de && h.vers ? ` ${h.de} → ${h.vers}` : ''}</strong>
                    <span className="muted"> — {h.par ?? 'utilisateur supprimé'}{h.le ? `, le ${formatAppDate(h.le.slice(0, 10))} à ${h.le.slice(11, 16)}` : ''}</span>
                    {h.detail ? <p>{h.detail}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {pvEdite && options ? (
        <BetonPvFormModal
          pv={pvEdite}
          options={options}
          onClose={() => setPvEdite(null)}
          onSaved={() => { setPvEdite(null); qc.invalidateQueries({ queryKey: ['beton'] }) }}
        />
      ) : null}
    </ModuleEntityShell>
  )
}
