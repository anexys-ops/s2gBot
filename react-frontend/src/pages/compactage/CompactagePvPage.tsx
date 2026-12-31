import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { clientsApi, compactageApi, proctorApi, sitesApi, type CompactagePv, type CompactagePvPayload } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import Modal from '../../components/Modal'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { calculerCompactage, COMPACTAGE_MESURES } from '../../lib/compactageCalc'
import { formatAppDate } from '../../lib/appLocale'
import { imprimerDocumentBeton } from '../beton/betonPrint'
import CompactageTabs from './CompactageTabs'
import CompactageRapportDocument from './CompactageRapportDocument'
import '../beton/beton-rapport.css'

type Ligne = { point_implantation: string; implantation: string; nature: string; mesures: Record<string, string> }
const LIGNE_VIDE = (): Ligne => ({ point_implantation: '', implantation: '', nature: '', mesures: {} })
const today = () => new Date().toISOString().slice(0, 10)
const fr = (n: number | null, d: number) => (n === null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }))
const VIDE = { numero_pv: '', date_prelevement: today(), date_emission: '', situation: '', client_id: '', site_id: '', entreprise: '', technicien_id: '', lab_centre_group_id: '', proctor_pv_id: '', notes: '' }
const ACTIONS: Record<string, string> = { creation: 'Rapport créé', validation: 'Validation', renvoi: 'Renvoi' }

/** Essai de compactage — fiche d'un PV : signalétique, Proctor de référence, points, commentaire, circuit et rapport. */
export default function CompactagePvPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : null
  const navigate = useNavigate()
  const qc = useQueryClient()
  const docRef = useRef<HTMLDivElement>(null)
  const [f, setF] = useState(VIDE)
  const [lignes, setLignes] = useState<Ligne[]>(Array.from({ length: 4 }, LIGNE_VIDE))
  const [commentaireId, setCommentaireId] = useState('')
  const [pointsCommentaire, setPointsCommentaire] = useState<string[]>([])
  const [commentaire, setCommentaire] = useState('')
  const [modifie, setModifie] = useState(false)
  const [essaye, setEssaye] = useState(false)
  const [choixPoints, setChoixPoints] = useState<string[] | null>(null)
  const [qr, setQr] = useState<[string | null, string | null] | null>(null)

  const { data: options } = useQuery({ queryKey: ['compactage', 'options'], queryFn: compactageApi.options })
  const { data: pv, isLoading, error } = useQuery({ queryKey: ['compactage', 'pv', id], queryFn: () => compactageApi.pv(id as number), enabled: id !== null })
  const { data: clients } = useQuery({ queryKey: ['clients', 'compactage'], queryFn: () => clientsApi.options() })
  const { data: sites } = useQuery({ queryKey: ['sites', 'compactage', f.client_id], queryFn: () => sitesApi.options({ client_id: Number(f.client_id) }), enabled: f.client_id !== '' })
  // Proctor de référence : uniquement les essais déjà saisis pour le client et le chantier choisis.
  const { data: proctors } = useQuery({
    queryKey: ['proctor', 'pvs', 'compactage', f.client_id, f.site_id],
    queryFn: () => proctorApi.pvs({ client_id: f.client_id, site_id: f.site_id }),
    enabled: f.client_id !== '' && f.site_id !== '',
  })
  const clientOptions = useMemo(() => {
    const rows = (Array.isArray(clients) ? clients : (clients as { data?: Array<{ id: number; name: string }> } | undefined)?.data) ?? []
    return rows.map((c) => ({ id: String(c.id), label: c.name }))
  }, [clients])
  const proctorChoisi = (proctors?.data ?? []).find((p) => String(p.id) === f.proctor_pv_id)
  const mvProctor = proctorChoisi?.masse_volumique_seche_max ?? (pv && String(pv.proctor.id) === f.proctor_pv_id ? pv.proctor.masse_volumique : null)
  const lecture = !!pv && !pv.droits.modifier

  useEffect(() => {
    if (!pv) return
    setF({
      numero_pv: pv.numero_pv, date_prelevement: pv.date_prelevement ?? '', date_emission: pv.date_emission ?? '', situation: pv.situation,
      client_id: pv.client ? String(pv.client.id) : '', site_id: pv.chantier ? String(pv.chantier.id) : '', entreprise: pv.entreprise ?? '',
      technicien_id: pv.technicien ? String(pv.technicien.id) : '', lab_centre_group_id: pv.centre ? String(pv.centre.id) : '',
      proctor_pv_id: pv.proctor.id ? String(pv.proctor.id) : '', notes: pv.notes ?? '',
    })
    setLignes(pv.points.length ? pv.points.map((p) => ({
      point_implantation: p.point_implantation ?? '', implantation: p.implantation ?? '', nature: p.nature ?? '',
      mesures: Object.fromEntries(Object.entries(p.mesures).map(([k, v]) => [k, v === null ? '' : String(v)])),
    })) : [LIGNE_VIDE()])
    setCommentaireId(pv.compactage_commentaire_id ? String(pv.compactage_commentaire_id) : '')
    setPointsCommentaire(pv.points_commentaire)
    setCommentaire(pv.commentaire ?? '')
    setModifie(false)
    setEssaye(false)
    const code = (t: string | null) => (t ? QRCode.toDataURL(t, { margin: 0, width: 260 }) : Promise.resolve(null))
    Promise.all([code(pv.signataires.page1.qr), code(pv.signataires.page2.qr)]).then(([a, b]) => setQr([a, b])).catch(() => setQr(null))
  }, [pv])

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((cur) => ({ ...cur, [k]: v })); setModifie(true) }
  const calculs = lignes.map((l) => calculerCompactage(l.mesures, mvProctor))
  const setNombre = (n: number) => {
    const count = Math.max(1, Math.min(60, n || 1))
    if (count >= lignes.length) setLignes([...lignes, ...Array.from({ length: count - lignes.length }, LIGNE_VIDE)])
    else {
      const pleines = lignes.slice(count).map((l, i) => ({ n: `P${count + i + 1}`, p: l.point_implantation || l.implantation || l.nature || Object.values(l.mesures).some((v) => v !== '') })).filter((x) => x.p)
      if (pleines.length > 0 && !window.confirm(`Les points ${pleines.map((x) => x.n).join(', ')} contiennent des données. Les supprimer ?`)) return
      setLignes(lignes.slice(0, count))
    }
    setModifie(true)
  }
  const majLigne = (i: number, patch: Partial<Ligne>) => { setLignes((cur) => cur.map((l, j) => (j === i ? { ...l, ...patch } : l))); setModifie(true) }
  const naviguer = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    const { ligne, colonne } = e.currentTarget.dataset
    const cible = document.querySelector<HTMLInputElement>(`input[data-ligne="${Number(ligne) + (e.key === 'ArrowDown' ? 1 : -1)}"][data-colonne="${colonne}"]`)
    e.preventDefault()
    if (cible) { cible.focus(); cible.select() }
  }

  const manquants = [
    !f.numero_pv.trim() && 'Numéro PV', !f.date_prelevement && 'Date de prélèvement', !f.situation.trim() && 'Situation de l’essai', !f.client_id && 'Client',
    !f.site_id && 'Chantier', !f.technicien_id && 'Technicien', !f.proctor_pv_id && 'Proctor de référence', !f.lab_centre_group_id && 'Centre',
  ].filter(Boolean) as string[]
  const invalides = lignes.some((l) => Object.values(l.mesures).some((v) => v !== '' && !Number.isFinite(Number(String(v).replace(',', '.')))))

  const appliquer = (res: CompactagePv) => {
    qc.setQueryData(['compactage', 'pv', res.id], res)
    qc.invalidateQueries({ queryKey: ['compactage', 'pvs'] })
    qc.invalidateQueries({ queryKey: ['compactage', 'rapports'] })
  }
  const save = useMutation({
    mutationFn: () => {
      const texte = (v: string) => (v.trim() === '' ? null : v.trim())
      const payload: CompactagePvPayload = {
        numero_pv: f.numero_pv.trim(), date_prelevement: f.date_prelevement, date_emission: f.date_emission || null, situation: f.situation.trim(),
        client_id: Number(f.client_id), site_id: Number(f.site_id), entreprise: texte(f.entreprise), technicien_id: Number(f.technicien_id),
        lab_centre_group_id: Number(f.lab_centre_group_id), proctor_pv_id: Number(f.proctor_pv_id), notes: texte(f.notes),
        points: lignes.map((l) => ({
          point_implantation: texte(l.point_implantation), implantation: texte(l.implantation), nature: texte(l.nature),
          mesures: Object.fromEntries(COMPACTAGE_MESURES.map((c) => [c.cle, l.mesures[c.cle] === undefined || l.mesures[c.cle] === '' ? null : Number(String(l.mesures[c.cle]).replace(',', '.'))])),
        })),
        ...(commentaireId ? { compactage_commentaire_id: Number(commentaireId) } : {}),
        points_commentaire: pointsCommentaire,
        // Le texte n'est envoyé que s'il a été retouché : sinon il se compose seul (commentaire type + points cochés).
        ...(pv && commentaire !== (pv.commentaire ?? '') ? { commentaire } : {}),
      }
      return id === null ? compactageApi.creer(payload) : compactageApi.modifier(id, payload)
    },
    onSuccess: (res) => { appliquer(res); setModifie(false); if (id === null) navigate(`/compactage/pvs/${res.id}`, { replace: true }) },
  })
  const statut = useMutation({ mutationFn: (v: { vers: string; note?: string }) => compactageApi.statut(id as number, v.vers, v.note), onSuccess: appliquer })
  const commentaireAuto = useMutation({ mutationFn: () => compactageApi.modifier(id as number, { commentaire: '' }), onSuccess: appliquer })
  const enregistrer = () => { setEssaye(true); if (manquants.length === 0 && !invalides) save.mutate() }
  const rang = (code: string) => (options?.statuts ?? []).findIndex((s) => s.value === code)
  const passer = (vers: string) => {
    if (pv?.statut && rang(vers) < rang(pv.statut)) {
      const note = window.prompt('Motif du renvoi à un statut précédent (facultatif) :', '')
      if (note !== null) statut.mutate({ vers, note })
      return
    }
    statut.mutate({ vers })
  }

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Essai de compactage', to: '/compactage/pvs' }, { label: pv ? `PV ${pv.numero_pv}` : id === null ? 'Nouveau PV' : 'PV' }]}
      moduleBarLabel="Laboratoire — Essai de compactage"
      title={id === null ? 'Nouveau PV de compactage' : `PV de compactage ${pv?.numero_pv ?? ''}`}
      subtitle={pv ? `${pv.client?.name ?? ''} · ${pv.statut ? `statut ${pv.statut} — ${pv.statut_label}` : 'en saisie : le rapport est créé dès que tous les points sont calculés'}` : 'Le Proctor de référence fournit la masse volumique sèche maximale utilisée pour l’indice de compactage.'}
      actions={(
        <>
          <Link to="/compactage/pvs" className="btn btn-secondary btn-sm">Tous les PV</Link>
          {pv?.droits.imprimer ? <button type="button" className="btn btn-secondary btn-sm" disabled={modifie} onClick={() => imprimerDocumentBeton(docRef.current, `PV ${pv.numero_pv}`)}>Lancer impression</button> : null}
          {!lecture ? <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending || (id !== null && !modifie)} onClick={enregistrer}>{save.isPending ? 'Enregistrement…' : id === null ? 'Créer le PV' : 'Enregistrer'}</button> : null}
        </>
      )}
    >
      <CompactageTabs />
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {save.error ? <p className="error" role="alert">{(save.error as Error).message}</p> : null}
      {statut.error ? <p className="error" role="alert">{(statut.error as Error).message}</p> : null}
      {essaye && manquants.length > 0 ? <p className="error" role="alert">Champs obligatoires à renseigner : {manquants.join(', ')}.</p> : null}
      {invalides ? <p className="error" role="alert">Une mesure n’est pas un nombre : corrigez-la avant d’enregistrer.</p> : null}
      {id !== null && isLoading ? <p className="muted">Chargement…</p> : (
        <>
          {pv?.statut ? (
            <section className="card beton-rapport-outils">
              <ol className="beton-circuit" aria-label="Circuit de validation du rapport">
                {(options?.statuts ?? []).map((e) => {
                  const etat = e.value === pv.statut ? 'courant' : rang(e.value) < rang(pv.statut as string) ? 'fait' : 'a-venir'
                  return <li key={e.value} className={`beton-circuit__etape beton-circuit__etape--${etat}`} aria-current={etat === 'courant' ? 'step' : undefined}><strong>{e.value}</strong><span>{e.label}</span></li>
                })}
              </ol>
              <p className="muted" style={{ margin: '0 0 0.5rem' }}>
                {pv.droits.modifier ? 'Vous traitez ce statut : vérifiez le PV, les mesures et le commentaire, puis faites passer le rapport au statut suivant.'
                  : pv.droits.traiter ? 'Ce statut n’autorise pas la modification.' : 'Votre groupe ne traite pas ce statut : le rapport est en consultation.'}
                {' '}{pv.signe ? 'Les signatures sont apposées et l’impression est disponible.' : 'Ni signature ni impression tant que le statut ne les autorise pas.'}
              </p>
              <div className="crud-actions" style={{ flexWrap: 'wrap' }}>
                {pv.droits.transitions.map((t) => {
                  const avance = rang(t.code) > rang(pv.statut as string)
                  return <button key={t.code} type="button" className={`btn btn-sm ${avance ? 'btn-primary' : 'btn-secondary'}`} disabled={statut.isPending || modifie} title={modifie ? 'Enregistrez d’abord vos modifications' : undefined} onClick={() => passer(t.code)}>{avance ? 'Valider et passer' : 'Renvoyer'} au statut {t.code} — {t.libelle}</button>
                })}
              </div>
            </section>
          ) : null}

          <fieldset disabled={lecture} className="beton-fieldset">
            <section className="card" style={{ padding: '0.9rem 1rem', marginBottom: '0.85rem' }}>
              <h3 className="ds-form-section__title">Signalétique</h3>
              <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                <label className="form-group">Numéro PV *<input value={f.numero_pv} maxLength={60} placeholder="0150475" onChange={(e) => set('numero_pv', e.target.value)} /></label>
                <label className="form-group">Référence laboratoire<input value={pv?.reference_labo ?? 'Attribuée à la création'} disabled /></label>
                <label className="form-group">Date de prélèvement *<input type="date" value={f.date_prelevement} onChange={(e) => set('date_prelevement', e.target.value)} /></label>
                <label className="form-group">Client *
                  <SearchableSelect options={clientOptions} value={f.client_id} onChange={(v) => { setF((c) => ({ ...c, client_id: v ? String(v) : '', site_id: '', proctor_pv_id: '' })); setModifie(true) }} placeholder="Choisir un client" emptyLabel="—" />
                </label>
                <label className="form-group">Chantier *
                  <select value={f.site_id} disabled={!f.client_id} onChange={(e) => { setF((c) => ({ ...c, site_id: e.target.value, proctor_pv_id: '' })); setModifie(true) }}><option value="">—</option>{(sites ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                </label>
                <label className="form-group">Entreprise<input value={f.entreprise} maxLength={160} onChange={(e) => set('entreprise', e.target.value)} /></label>
                <label className="form-group">Technicien *
                  <select value={f.technicien_id} onChange={(e) => set('technicien_id', e.target.value)}><option value="">—</option>{(options?.techniciens ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                </label>
                <label className="form-group">Centre *
                  <select value={f.lab_centre_group_id} onChange={(e) => set('lab_centre_group_id', e.target.value)}><option value="">—</option>{(options?.centres ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select>
                </label>
                <label className="form-group">Date d’émission<input type="date" value={f.date_emission} onChange={(e) => set('date_emission', e.target.value)} /></label>
              </div>
              <label className="form-group">Situation de l’essai *<input value={f.situation} maxLength={500} placeholder="Couche de fondation route 4 pk0+000 au pk0+100 zone 10" onChange={(e) => set('situation', e.target.value)} /></label>
              <label className="form-group">
                Proctor de référence *
                <select value={f.proctor_pv_id} disabled={!f.client_id || !f.site_id} onChange={(e) => set('proctor_pv_id', e.target.value)}>
                  <option value="">{!f.client_id || !f.site_id ? 'Choisir d’abord le client et le chantier' : (proctors?.data ?? []).length === 0 ? 'Aucun essai Proctor pour ce client et ce chantier' : 'Choisir un essai Proctor'}</option>
                  {pv?.proctor.id && !(proctors?.data ?? []).some((p) => p.id === pv.proctor.id) ? <option value={pv.proctor.id}>{pv.proctor.reference}</option> : null}
                  {(proctors?.data ?? []).map((p) => (
                    <option key={p.id} value={p.id} disabled={p.masse_volumique_seche_max === null}>
                      {p.reference_labo} — {p.type_proctor_label}{p.masse_volumique_seche_max === null ? ' (sans résultat)' : ` · ρd max ${fr(p.masse_volumique_seche_max, 2)} Mg/m³ · W ${fr(p.teneur_eau_optimale, 1)} %`}
                    </option>
                  ))}
                </select>
              </label>
              {mvProctor ? <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>Masse volumique sèche maximale reprise du Proctor : <strong>{fr(mvProctor, 2)} Mg/m³</strong>. Elle sert au calcul de la masse volumique corrigée et de l’indice de compactage.</p> : null}
            </section>

            <section className="card" style={{ padding: '0.9rem 1rem', marginBottom: '0.85rem' }}>
              <h3 className="ds-form-section__title">Points de compactage</h3>
              <label className="form-group" style={{ maxWidth: '14rem' }}>Nombre d’échantillons<input type="number" min={1} max={60} value={lignes.length} onChange={(e) => setNombre(Number(e.target.value))} /></label>
              <p className="muted" style={{ fontSize: '0.82rem', margin: '0 0 0.5rem' }}>Volumes en cm³, masses en g. Les colonnes grisées se calculent pendant la saisie. Flèches ↑ et ↓ : même colonne, ligne voisine.</p>
              <div className="table-wrap">
                <table className="data-table data-table--compact beton-grid">
                  <thead>
                    <tr>
                      <th>N°</th><th>Point d’implantation</th><th>Implantation</th><th>Nature</th>
                      {COMPACTAGE_MESURES.map((c) => <th key={c.cle} className="data-table__num">{c.label} ({c.unite})</th>)}
                      <th className="data-table__num">Volume du trou (cm³)</th><th className="data-table__num">W (%)</th><th className="data-table__num">ρh (g/cm³)</th><th className="data-table__num">ρd (g/cm³)</th>
                      <th className="data-table__num">&gt; 20 mm (%)</th><th className="data-table__num">ρ Proctor</th><th className="data-table__num">ρ corrigée</th><th className="data-table__num">Indice (%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lignes.map((l, i) => (
                      <tr key={i}>
                        <td className="data-table__code">P{i + 1}</td>
                        {(['point_implantation', 'implantation', 'nature'] as const).map((k) => (
                          <td key={k}><input className="beton-grid__text" value={l[k]} maxLength={160} aria-label={`${k === 'point_implantation' ? 'Point d’implantation' : k === 'implantation' ? 'Implantation' : 'Nature'} — P${i + 1}`} data-ligne={i} data-colonne={k} onKeyDown={naviguer} onChange={(e) => majLigne(i, { [k]: e.target.value })} /></td>
                        ))}
                        {COMPACTAGE_MESURES.map((c) => (
                          <td key={c.cle} className="data-table__num"><input className="beton-grid__input" inputMode="decimal" value={l.mesures[c.cle] ?? ''} aria-label={`${c.label} — P${i + 1}`} data-ligne={i} data-colonne={c.cle} onKeyDown={naviguer} onChange={(e) => majLigne(i, { mesures: { ...l.mesures, [c.cle]: e.target.value } })} /></td>
                        ))}
                        <td className="data-table__num beton-grid__calc">{fr(calculs[i].volume_trou, 2)}</td>
                        <td className="data-table__num beton-grid__calc">{fr(calculs[i].teneur_eau, 1)}</td>
                        <td className="data-table__num beton-grid__calc">{fr(calculs[i].masse_volumique_humide, 2)}</td>
                        <td className="data-table__num beton-grid__calc">{fr(calculs[i].masse_volumique_seche, 2)}</td>
                        <td className="data-table__num beton-grid__calc">{fr(calculs[i].pourcentage_20mm, 1)}</td>
                        <td className="data-table__num beton-grid__calc">{fr(calculs[i].masse_volumique_proctor, 2)}</td>
                        <td className="data-table__num beton-grid__calc">{fr(calculs[i].masse_volumique_corrigee, 2)}</td>
                        <td className="data-table__num beton-grid__calc beton-grid__calc--main">{fr(calculs[i].indice_compactage, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {pv ? (
              <section className="card beton-rapport-outils">
                <h3 className="ds-form-section__title">Commentaire du rapport</h3>
                <div className="crud-actions" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
                  <label className="form-group" style={{ margin: 0, flex: '1 1 24rem' }}>
                    Commentaire type
                    <select value={commentaireId} onChange={(e) => { setCommentaireId(e.target.value); setModifie(true) }}>
                      {(options?.commentaires ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.libelle}</option>)}
                    </select>
                  </label>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChoixPoints(pointsCommentaire)}>Points{pointsCommentaire.length ? ` (${pointsCommentaire.join(', ')})` : ''}</button>
                </div>
                <label className="form-group">
                  Texte du commentaire {pv.commentaire_manuel ? <span className="muted">(retouché à la main)</span> : <span className="muted">(composé automatiquement)</span>}
                  <textarea rows={3} maxLength={3000} value={commentaire} onChange={(e) => { setCommentaire(e.target.value); setModifie(true) }} />
                </label>
                {pv.commentaire_manuel ? <div className="crud-actions"><button type="button" className="btn btn-secondary btn-sm" disabled={commentaireAuto.isPending} onClick={() => commentaireAuto.mutate()}>Remettre le commentaire automatique</button></div> : null}
                <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>Le texte se recompose à l’enregistrement à partir du commentaire type et des points cochés, tant qu’il n’a pas été retouché à la main.</p>
              </section>
            ) : null}
          </fieldset>

          {pv?.complet ? (
            <>
              {modifie ? <p className="muted">Enregistrez pour mettre l’aperçu du rapport à jour.</p> : null}
              <div className="beton-rapport-apercu"><CompactageRapportDocument ref={docRef} pv={pv} qr={qr} /></div>
            </>
          ) : pv ? <p className="beton-message" role="status">Le rapport sera créé au premier statut du circuit dès que tous les points auront leur indice de compactage.</p> : null}

          {pv && pv.historique.length > 0 ? (
            <section className="card beton-rapport-outils">
              <h3 className="ds-form-section__title">Historique du rapport</h3>
              <ul className="beton-commentaires">
                {pv.historique.map((h) => (
                  <li key={h.id}>
                    <strong>{ACTIONS[h.action] ?? h.action}{h.de && h.vers ? ` ${h.de} → ${h.vers}` : h.vers ? ` — statut ${h.vers}` : ''}</strong>
                    <span className="muted"> — {h.par ?? 'utilisateur supprimé'}{h.le ? `, le ${formatAppDate(h.le.slice(0, 10))} à ${h.le.slice(11, 16)}` : ''}</span>
                    {h.detail ? <p>{h.detail}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {choixPoints !== null ? (
        <Modal title="Points à citer dans le commentaire" onClose={() => setChoixPoints(null)}>
          <p className="muted" style={{ marginTop: 0 }}>Cochez les points de compactage à ajouter au commentaire, puis validez.</p>
          <div style={{ display: 'grid', gap: '0.35rem' }}>
            {lignes.map((_, i) => {
              const numero = `P${i + 1}`
              return (
                <label key={numero} className="pdf-layout-editor__check">
                  <input type="checkbox" checked={choixPoints.includes(numero)} onChange={() => setChoixPoints(choixPoints.includes(numero) ? choixPoints.filter((x) => x !== numero) : [...choixPoints, numero])} />
                  {numero} — indice de compactage {calculs[i].indice_compactage === null ? 'non calculé' : `${fr(calculs[i].indice_compactage, 0)} %`}
                </label>
              )
            })}
          </div>
          <div className="crud-actions" style={{ justifyContent: 'flex-end', marginTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChoixPoints(null)}>Annuler</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { setPointsCommentaire(lignes.map((_, i) => `P${i + 1}`).filter((n) => choixPoints.includes(n))); setChoixPoints(null); setModifie(true) }}>Valider</button>
          </div>
        </Modal>
      ) : null}
    </ModuleEntityShell>
  )
}
