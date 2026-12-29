import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { clientsApi, proctorApi, sitesApi, type ProctorPv, type ProctorPvPayload } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { calculerProctor, optimumProctor, PROCTOR_COLONNES, PROCTOR_MESURES, saturationProctor, type ProctorNorme } from '../../lib/proctorCalc'
import { imprimerDocumentBeton } from '../beton/betonPrint'
import ProctorChart from './ProctorChart'
import ProctorRapportDocument from './ProctorRapportDocument'
import '../beton/beton-rapport.css'

type Onglet = 'signaletique' | 'donnees' | 'resultats' | 'rapport'
type Ligne = Record<string, string>
const ONGLETS: Array<[Onglet, string]> = [['signaletique', 'Signalétique'], ['donnees', 'Données Proctor'], ['resultats', 'Résultats et courbe'], ['rapport', 'Rapport']]
const today = () => new Date().toISOString().slice(0, 10)
const fr = (n: number | null, d: number) => (n === null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }))
const VIDE = {
  reference_rapport: '', norme: 'nf_p94_093' as ProctorNorme, type_proctor: 'modifie', client_id: '', site_id: '', lab_centre_group_id: '', technicien_id: '',
  date_prelevement: today(), date_reception: '', date_essai: today(), date_emission: '', lieu_prelevement: '', profondeur: '', nature_materiau: '', couleur: '',
  etat_reception: 'R.A.S', preleve_par: 's2g', preleve_par_autre: '', designation_materiau: '', provenance: 'N.C', destination: '',
  ps: '2.65', dmax: '', type_ps: '', dame: '', moule: '', courbe_type: '1', masse_volumique_corrigee: '', teneur_eau_corrigee: '', notes: '',
}
/** Champs de la signalétique sans lesquels l'essai ne s'enregistre pas. */
const OBLIGATOIRES: Array<[keyof typeof VIDE, string]> = [
  ['client_id', 'client'], ['site_id', 'chantier'], ['lab_centre_group_id', 'centre'], ['technicien_id', 'technicien'],
  ['date_prelevement', 'date de prélèvement'], ['lieu_prelevement', 'lieu de prélèvement'], ['date_reception', 'date de réception'],
]

/** Essai Proctor — fiche d'un PV : signalétique, pesées des échantillons, résultats avec courbe, rapport. */
export default function ProctorPvPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : null
  const navigate = useNavigate()
  const qc = useQueryClient()
  const docRef = useRef<HTMLDivElement>(null)
  const [onglet, setOnglet] = useState<Onglet>('signaletique')
  const [f, setF] = useState(VIDE)
  const [refus, setRefus] = useState<Record<string, string>>({})
  const [lignes, setLignes] = useState<Ligne[]>(Array.from({ length: 5 }, () => ({})))
  const [commentaire, setCommentaire] = useState('')
  const [modifie, setModifie] = useState(false)
  const [qr, setQr] = useState<[string | null, string | null] | null>(null)

  const { data: options } = useQuery({ queryKey: ['proctor', 'options'], queryFn: proctorApi.options })
  const { data: pv, isLoading, error } = useQuery({ queryKey: ['proctor', 'pv', id], queryFn: () => proctorApi.pv(id as number), enabled: id !== null })
  const { data: clients } = useQuery({ queryKey: ['clients', 'proctor'], queryFn: () => clientsApi.list() })
  const { data: sites } = useQuery({ queryKey: ['sites', 'proctor', f.client_id], queryFn: () => sitesApi.list({ client_id: Number(f.client_id) }), enabled: f.client_id !== '' })
  const clientOptions = useMemo(() => {
    const rows = (Array.isArray(clients) ? clients : (clients as { data?: Array<{ id: number; name: string }> } | undefined)?.data) ?? []
    return rows.map((c) => ({ id: String(c.id), label: c.name }))
  }, [clients])

  // Chargement d'un PV existant dans le formulaire.
  useEffect(() => {
    if (!pv) return
    setF({
      reference_rapport: pv.reference_rapport ?? '', norme: pv.norme, type_proctor: pv.type_proctor,
      client_id: pv.client ? String(pv.client.id) : '', site_id: pv.chantier ? String(pv.chantier.id) : '',
      lab_centre_group_id: pv.centre ? String(pv.centre.id) : '', technicien_id: pv.technicien ? String(pv.technicien.id) : '',
      date_prelevement: pv.date_prelevement ?? '', date_reception: pv.date_reception ?? '', date_essai: pv.date_essai ?? '', date_emission: pv.date_emission ?? '',
      lieu_prelevement: pv.lieu_prelevement ?? '', profondeur: pv.profondeur ?? '', nature_materiau: pv.nature_materiau ?? '', couleur: pv.couleur ?? '',
      etat_reception: pv.etat_reception ?? '', preleve_par: pv.preleve_par, preleve_par_autre: pv.preleve_par_autre ?? '',
      designation_materiau: pv.designation_materiau ?? '', provenance: pv.provenance ?? '', destination: pv.destination ?? '',
      ps: String(pv.ps ?? 2.65), dmax: pv.dmax ?? '', type_ps: pv.type_ps ?? '', dame: pv.dame ?? '', moule: pv.moule ?? '', courbe_type: String(pv.courbe_type),
      masse_volumique_corrigee: pv.masse_volumique_corrigee === null || pv.masse_volumique_corrigee === undefined ? '' : String(pv.masse_volumique_corrigee),
      teneur_eau_corrigee: pv.teneur_eau_corrigee === null || pv.teneur_eau_corrigee === undefined ? '' : String(pv.teneur_eau_corrigee), notes: pv.notes ?? '',
    })
    setRefus({ ...pv.refus })
    setLignes(pv.echantillons.length ? pv.echantillons.map((e) => Object.fromEntries(Object.entries(e.mesures).map(([k, v]) => [k, v === null ? '' : String(v)]))) : [{}])
    setCommentaire(pv.commentaire ?? '')
    setModifie(false)
    const code = (t: string | null) => (t ? QRCode.toDataURL(t, { margin: 0, width: 260 }) : Promise.resolve(null))
    Promise.all([code(pv.signataires.page1.qr), code(pv.signataires.page2.qr)]).then(([a, b]) => setQr([a, b])).catch(() => setQr(null))
  }, [pv])

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((cur) => ({ ...cur, [k]: v })); setModifie(true) }
  const champs = PROCTOR_MESURES[f.norme]
  const colonnes = PROCTOR_COLONNES[f.norme]
  const colonnesProctor = colonnes.filter((c) => !c.teneur).length
  const manquants = OBLIGATOIRES.filter(([k]) => String(f[k]).trim() === '').map(([, label]) => label)
  const nombre = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))
  const tamis = options?.refus[f.norme] ?? (f.norme === 'en_13286_2' ? ['16', '31.5', '63'] : ['5', '20'])
  const ps = Number(f.ps.replace(',', '.')) || 2.65
  const calculs = lignes.map((l) => calculerProctor(f.norme, l))
  const points = calculs
    .map((c, i) => ({ numero: `P${i + 1}`, w: c.teneur_eau, pd: c.masse_volumique_seche }))
    .filter((p): p is { numero: string; w: number; pd: number } => p.w !== null && p.pd !== null)
  const opt = optimumProctor(points)
  const sigle = f.type_proctor === 'normal' ? 'OPN' : 'OPM'

  /** Nombre d'échantillons : ajoute des lignes vides, ou retire les dernières après confirmation si elles sont renseignées. */
  const setNombre = (n: number) => {
    const count = Math.max(1, Math.min(30, n || 1))
    if (count >= lignes.length) {
      setLignes([...lignes, ...Array.from({ length: count - lignes.length }, () => ({}))])
    } else {
      const retirees = lignes.slice(count).map((l, i) => ({ numero: `P${count + i + 1}`, pleine: Object.values(l).some((v) => v !== '') })).filter((x) => x.pleine)
      if (retirees.length > 0 && !window.confirm(`Les lignes ${retirees.map((x) => x.numero).join(', ')} contiennent des pesées. Les supprimer ?`)) return
      setLignes(lignes.slice(0, count))
    }
    setModifie(true)
  }
  const setCellule = (i: number, cle: string, v: string) => { setLignes((cur) => cur.map((l, j) => (j === i ? { ...l, [cle]: v } : l))); setModifie(true) }
  const naviguer = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    const { ligne, colonne } = e.currentTarget.dataset
    const cible = document.querySelector<HTMLInputElement>(`input[data-ligne="${Number(ligne) + (e.key === 'ArrowDown' ? 1 : -1)}"][data-colonne="${colonne}"]`)
    e.preventDefault()
    if (cible) { cible.focus(); cible.select() }
  }

  const save = useMutation({
    mutationFn: () => {
      const texte = (v: string) => (v.trim() === '' ? null : v.trim())
      const payload: ProctorPvPayload = {
        reference_rapport: texte(f.reference_rapport), norme: f.norme, type_proctor: f.type_proctor,
        client_id: f.client_id ? Number(f.client_id) : null, site_id: f.site_id ? Number(f.site_id) : null,
        lab_centre_group_id: f.lab_centre_group_id ? Number(f.lab_centre_group_id) : null, technicien_id: f.technicien_id ? Number(f.technicien_id) : null,
        date_prelevement: f.date_prelevement || null, date_reception: f.date_reception || null, date_essai: f.date_essai || null, date_emission: f.date_emission || null,
        lieu_prelevement: texte(f.lieu_prelevement), profondeur: texte(f.profondeur), nature_materiau: texte(f.nature_materiau), couleur: texte(f.couleur),
        etat_reception: texte(f.etat_reception), preleve_par: f.preleve_par, preleve_par_autre: texte(f.preleve_par_autre),
        designation_materiau: texte(f.designation_materiau), provenance: texte(f.provenance), destination: texte(f.destination),
        refus, ps, dmax: texte(f.dmax), type_ps: f.type_ps || null, dame: f.dame || null, moule: f.moule || null, courbe_type: Number(f.courbe_type),
        masse_volumique_corrigee: nombre(f.masse_volumique_corrigee), teneur_eau_corrigee: nombre(f.teneur_eau_corrigee), notes: texte(f.notes),
        echantillons: lignes.map((l) => ({ mesures: Object.fromEntries(champs.map((c) => [c.cle, l[c.cle] === undefined || l[c.cle] === '' ? null : Number(String(l[c.cle]).replace(',', '.'))])) })),
        // Le commentaire n'est envoyé que s'il a été retouché : sinon il reste automatique et suit les résultats.
        ...(pv && commentaire !== (pv.commentaire ?? '') ? { commentaire } : {}),
      }
      return id === null ? proctorApi.creer(payload) : proctorApi.modifier(id, payload)
    },
    onSuccess: (res: ProctorPv) => {
      qc.setQueryData(['proctor', 'pv', res.id], res)
      qc.invalidateQueries({ queryKey: ['proctor', 'pvs'] })
      setModifie(false)
      if (id === null) navigate(`/proctor/${res.id}`, { replace: true })
    },
  })
  const commentaireAuto = useMutation({
    mutationFn: () => proctorApi.modifier(id as number, { commentaire: '' }),
    onSuccess: (res) => qc.setQueryData(['proctor', 'pv', res.id], res),
  })
  // Modèle du rapport (courbe seule ou avec saturation) : choisi au moment d'imprimer, enregistré aussitôt s'il n'y a rien d'autre en attente.
  const modele = useMutation({
    mutationFn: (type: number) => proctorApi.modifier(id as number, { courbe_type: type }),
    onSuccess: (res) => qc.setQueryData(['proctor', 'pv', res.id], res),
  })
  const choisirModele = (v: string) => { if (modifie || id === null) set('courbe_type', v); else { setF((cur) => ({ ...cur, courbe_type: v })); modele.mutate(Number(v)) } }
  const corrigesInvalides = [f.masse_volumique_corrigee, f.teneur_eau_corrigee].some((v) => v.trim() !== '' && !Number.isFinite(Number(v.replace(',', '.'))))
  const invalides = corrigesInvalides || lignes.some((l) => Object.values(l).some((v) => v !== '' && !Number.isFinite(Number(String(v).replace(',', '.')))))

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Essai Proctor', to: '/proctor' }, { label: pv?.reference_labo ?? (id === null ? 'Nouvel essai' : 'Essai') }]}
      moduleBarLabel="Laboratoire — Essai Proctor"
      title={id === null ? 'Nouvel essai Proctor' : `Essai Proctor ${pv?.reference_labo ?? ''}`}
      subtitle={pv ? `${pv.norme_label} · ${pv.type_proctor_label} · ${pv.client?.name ?? 'client non renseigné'}` : 'Un essai par PV : signalétique, pesées des échantillons, courbe et rapport.'}
      actions={(
        <>
          <Link to="/proctor" className="btn btn-secondary btn-sm">Tous les essais</Link>
          <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending || invalides || manquants.length > 0 || (id !== null && !modifie)} onClick={() => save.mutate()}>
            {save.isPending ? 'Enregistrement…' : id === null ? 'Créer l’essai' : 'Enregistrer'}
          </button>
        </>
      )}
    >
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {save.error ? <p className="error" role="alert">{(save.error as Error).message}</p> : null}
      {invalides ? <p className="error" role="alert">Une valeur saisie n’est pas un nombre : corrigez-la avant d’enregistrer.</p> : null}
      {manquants.length > 0 && (modifie || id === null) ? <p className="error" role="alert">À renseigner dans la signalétique : {manquants.join(', ')}.</p> : null}
      {id !== null && isLoading ? <p className="muted">Chargement…</p> : (
        <>
          <div className="mission-task-list__filters" role="tablist" aria-label="Parties de l’essai">
            {ONGLETS.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={onglet === k} className={`beton-type${onglet === k ? ' beton-type--active' : ''}`} onClick={() => setOnglet(k)}>{label}</button>
            ))}
          </div>

          {onglet === 'signaletique' ? (
            <section className="card" style={{ padding: '0.9rem 1rem' }}>
              <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                <label className="form-group">Norme *
                  <select value={f.norme} onChange={(e) => set('norme', e.target.value as ProctorNorme)}>{(options?.normes ?? []).map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}</select>
                </label>
                <label className="form-group">Type Proctor *
                  <select value={f.type_proctor} onChange={(e) => set('type_proctor', e.target.value)}>{(options?.types ?? []).map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}</select>
                </label>
                <label className="form-group">Référence laboratoire<input value={pv?.reference_labo ?? 'Attribuée à la création'} disabled /></label>
                <label className="form-group">Référence rapport<input value={f.reference_rapport} maxLength={80} placeholder="25/63-ES-2026" onChange={(e) => set('reference_rapport', e.target.value)} /></label>
                <label className="form-group">Client *
                  <SearchableSelect options={clientOptions} value={f.client_id} onChange={(v) => { setF((c) => ({ ...c, client_id: v ? String(v) : '', site_id: '' })); setModifie(true) }} placeholder="Choisir un client" emptyLabel="—" />
                </label>
                <label className="form-group">Chantier *
                  <select value={f.site_id} disabled={!f.client_id} onChange={(e) => set('site_id', e.target.value)}><option value="">—</option>{(sites ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                </label>
                <label className="form-group">Centre *
                  <select value={f.lab_centre_group_id} onChange={(e) => set('lab_centre_group_id', e.target.value)}><option value="">—</option>{(options?.centres ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select>
                </label>
                <label className="form-group">Technicien *
                  <select value={f.technicien_id} onChange={(e) => set('technicien_id', e.target.value)}><option value="">—</option>{(options?.techniciens ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                </label>
                <label className="form-group">Date de prélèvement *<input type="date" required value={f.date_prelevement} onChange={(e) => set('date_prelevement', e.target.value)} /></label>
                <label className="form-group">Lieu de prélèvement *<input required value={f.lieu_prelevement} maxLength={255} onChange={(e) => set('lieu_prelevement', e.target.value)} /></label>
                <label className="form-group">Date de réception *<input type="date" required value={f.date_reception} onChange={(e) => set('date_reception', e.target.value)} /></label>
                <label className="form-group">Date d’essai<input type="date" value={f.date_essai} onChange={(e) => set('date_essai', e.target.value)} /></label>
                <label className="form-group">Profondeur<input value={f.profondeur} maxLength={60} placeholder="1,20 m" onChange={(e) => set('profondeur', e.target.value)} /></label>
                <label className="form-group">Nature du matériau<input value={f.nature_materiau} maxLength={160} placeholder="argile" onChange={(e) => set('nature_materiau', e.target.value)} /></label>
                <label className="form-group">Couleur<input value={f.couleur} maxLength={80} placeholder="brunâtre" onChange={(e) => set('couleur', e.target.value)} /></label>
                <label className="form-group">État du matériau à la réception<input value={f.etat_reception} maxLength={160} onChange={(e) => set('etat_reception', e.target.value)} /></label>
                <label className="form-group">Prélèvement effectué par
                  <select value={f.preleve_par} onChange={(e) => set('preleve_par', e.target.value)}>{(options?.preleve_par ?? []).map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}</select>
                </label>
                {f.preleve_par === 'autre' ? <label className="form-group">Préciser<input value={f.preleve_par_autre} maxLength={120} onChange={(e) => set('preleve_par_autre', e.target.value)} /></label> : null}
                <label className="form-group">Désignation du matériau<input value={f.designation_materiau} maxLength={255} onChange={(e) => set('designation_materiau', e.target.value)} /></label>
                <label className="form-group">Provenance<input value={f.provenance} maxLength={255} onChange={(e) => set('provenance', e.target.value)} /></label>
                {tamis.map((t) => (
                  <label className="form-group" key={t}>Refus à {t.replace('.', ',')} mm (%)<input inputMode="decimal" value={refus[t] ?? ''} maxLength={40} onChange={(e) => { setRefus((cur) => ({ ...cur, [t]: e.target.value })); setModifie(true) }} /></label>
                ))}
                <label className="form-group">ρs (Mg/m³)<input inputMode="decimal" value={f.ps} onChange={(e) => set('ps', e.target.value)} /></label>
                {f.norme === 'en_13286_2' ? (
                  <>
                    <label className="form-group">Dmax (mm)<input value={f.dmax} maxLength={40} onChange={(e) => set('dmax', e.target.value)} /></label>
                    <label className="form-group">Type de ρs
                      <select value={f.type_ps} onChange={(e) => set('type_ps', e.target.value)}><option value="">—</option>{(options?.types_ps ?? []).map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}</select>
                    </label>
                    <label className="form-group">Dame
                      <select value={f.dame} onChange={(e) => set('dame', e.target.value)}><option value="">—</option>{(options?.lettres ?? []).map((l) => <option key={l} value={l}>{l}</option>)}</select>
                    </label>
                    <label className="form-group">Moule
                      <select value={f.moule} onChange={(e) => set('moule', e.target.value)}><option value="">—</option>{(options?.lettres ?? []).map((l) => <option key={l} value={l}>{l}</option>)}</select>
                    </label>
                  </>
                ) : null}
              </div>
              <label className="form-group" style={{ marginTop: '0.5rem' }}>Notes<textarea rows={2} value={f.notes} maxLength={2000} onChange={(e) => set('notes', e.target.value)} /></label>
            </section>
          ) : null}

          {onglet === 'donnees' ? (
            <section className="card" style={{ padding: '0.9rem 1rem' }}>
              <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 14rem))' }}>
                <label className="form-group">
                  Nombre d’échantillons
                  <input type="number" min={1} max={30} value={lignes.length} onChange={(e) => setNombre(Number(e.target.value))} />
                </label>
                <label className="form-group">Masse volumique corrigée (Mg/m³)<input inputMode="decimal" value={f.masse_volumique_corrigee} onChange={(e) => set('masse_volumique_corrigee', e.target.value)} /></label>
                <label className="form-group">Teneur en eau corrigée (%)<input inputMode="decimal" value={f.teneur_eau_corrigee} onChange={(e) => set('teneur_eau_corrigee', e.target.value)} /></label>
              </div>
              <p className="muted" style={{ fontSize: '0.82rem', margin: '0 0 0.5rem' }}>Masses en g, volume en cm³. Les colonnes grisées se calculent pendant la saisie. Flèches ↑ et ↓ : même colonne, ligne voisine. Les deux valeurs corrigées, une fois saisies, sont reprises dans le commentaire du rapport.</p>
              <div className="table-wrap">
                <table className="data-table data-table--compact beton-grid">
                  <thead>
                    {colonnesProctor < colonnes.length ? (
                      <tr>
                        <th />
                        <th colSpan={colonnesProctor} style={{ textAlign: 'center' }}>ESSAI PROCTOR</th>
                        <th colSpan={colonnes.length - colonnesProctor} style={{ textAlign: 'center' }} className="proctor-groupe-teneur">DÉTERMINATION DE LA TENEUR EN EAU</th>
                      </tr>
                    ) : null}
                    <tr>
                      <th>N°</th>
                      {colonnes.map((c) => <th key={c.cle} className="data-table__num">{c.label} ({c.unite})</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {lignes.map((l, i) => (
                      <tr key={i}>
                        <td className="data-table__code">P{i + 1}</td>
                        {colonnes.map((c) => {
                          if (!c.calcul) {
                            return (
                              <td key={c.cle} className="data-table__num">
                                <input className="beton-grid__input" inputMode="decimal" value={l[c.cle] ?? ''} aria-label={`${c.label} — P${i + 1}`} data-ligne={i} data-colonne={c.cle} onKeyDown={naviguer} onChange={(e) => setCellule(i, c.cle, e.target.value)} />
                              </td>
                            )
                          }
                          const w = calculs[i].teneur_eau
                          const valeur = c.cle === 'sr100' || c.cle === 'sr80'
                            ? (w === null ? null : saturationProctor(w, c.cle === 'sr100' ? 100 : 80, ps))
                            : calculs[i][c.cle as keyof (typeof calculs)[number]]
                          return <td key={c.cle} className={`data-table__num beton-grid__calc${c.principal ? ' beton-grid__calc--main' : ''}`}>{fr(valeur, c.decimales ?? 1)}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {onglet === 'resultats' ? (
            <section className="card" style={{ padding: '0.9rem 1rem' }}>
              <div className="bdoc-tuiles" style={{ maxWidth: '46rem' }}>
                <div className="bdoc-tuile"><span>Masse volumique sèche maximale</span><strong>{opt ? fr(opt.pd, 2) : '—'}</strong><em>ρd{sigle} · Mg/m³</em></div>
                <div className="bdoc-tuile"><span>Teneur en eau optimale</span><strong>{opt ? fr(opt.w, 1) : '—'}</strong><em>W{sigle} · %</em></div>
                <div className="bdoc-tuile"><span>Type d’essai</span><strong style={{ fontSize: '13px' }}>{f.type_proctor === 'normal' ? 'Proctor normal' : 'Proctor modifié'}</strong><em>ρs = {fr(ps, 2)} Mg/m³</em></div>
              </div>
              <label className="form-group" style={{ maxWidth: '22rem' }}>
                Courbe
                <select value={f.courbe_type} onChange={(e) => set('courbe_type', e.target.value)}>
                  <option value="1">Type 1 — courbe Proctor seule</option>
                  <option value="2">Type 2 — avec les courbes de saturation Sr = 100 % et 80 %</option>
                </select>
              </label>
              <div style={{ maxWidth: '46rem' }}>
                <ProctorChart points={points} type={f.courbe_type === '2' ? 2 : 1} sigle={sigle} reference={pv?.reference_labo ?? 'à venir'} ps={ps} />
              </div>
              <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                <table className="data-table data-table--compact">
                  <thead><tr><th>N° échantillon</th><th className="data-table__num">Masse volumique sèche (Mg/m³)</th><th className="data-table__num">W moyenne (%)</th><th className="data-table__num">ρs</th><th className="data-table__num">ρd à Sr = 100 %</th><th className="data-table__num">ρd à Sr = 80 %</th></tr></thead>
                  <tbody>
                    {points.length === 0 ? <tr><td colSpan={6} className="muted" style={{ textAlign: 'center', padding: '1.2rem' }}>Saisissez les pesées dans l’onglet « Données Proctor ».</td></tr> : points.map((p) => (
                      <tr key={p.numero} className={opt && p.w === opt.w && p.pd === opt.pd ? 'proctor-optimum' : undefined}>
                        <td>{p.numero}{opt && p.w === opt.w && p.pd === opt.pd ? ' — optimum' : ''}</td>
                        <td className="data-table__num">{fr(p.pd, 2)}</td><td className="data-table__num">{fr(p.w, 1)}</td><td className="data-table__num">{fr(ps, 2)}</td>
                        <td className="data-table__num">{fr(saturationProctor(p.w, 100, ps), 2)}</td><td className="data-table__num">{fr(saturationProctor(p.w, 80, ps), 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ fontSize: '0.82rem' }}>L’optimum retenu est le sommet de la courbe : le premier échantillon, par teneur en eau croissante, après lequel la masse volumique sèche redescend. Ce résultat est celui que reprendra l’essai de compactage.</p>
            </section>
          ) : null}

          {onglet === 'rapport' ? (
            id === null || !pv ? <p className="muted">Créez l’essai pour préparer son rapport.</p> : (
              <>
                <section className="card beton-rapport-outils">
                  <label className="form-group">
                    Commentaire du rapport {pv.commentaire_manuel ? <span className="muted">(corrigé à la main)</span> : <span className="muted">(automatique)</span>}
                    <textarea rows={3} maxLength={3000} value={commentaire} onChange={(e) => { setCommentaire(e.target.value); setModifie(true) }} placeholder="Le commentaire se rédige automatiquement dès que l’optimum est connu." />
                  </label>
                  <div className="crud-actions" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
                    <label className="form-group" style={{ margin: 0 }}>Date d’émission<input type="date" value={f.date_emission} onChange={(e) => set('date_emission', e.target.value)} /></label>
                    <label className="form-group" style={{ margin: 0 }}>Modèle de rapport
                      <select value={f.courbe_type} disabled={modele.isPending} onChange={(e) => choisirModele(e.target.value)}>
                        <option value="1">Type 1 — courbe Proctor seule</option>
                        <option value="2">Type 2 — avec les courbes de saturation</option>
                      </select>
                    </label>
                    {pv.commentaire_manuel ? <button type="button" className="btn btn-secondary btn-sm" disabled={commentaireAuto.isPending} onClick={() => commentaireAuto.mutate()}>Remettre le commentaire automatique</button> : null}
                    <button type="button" className="btn btn-primary btn-sm" disabled={modifie} title={modifie ? 'Enregistrez d’abord vos modifications' : undefined}
                      onClick={() => imprimerDocumentBeton(docRef.current, pv.reference_rapport ?? pv.reference_labo ?? 'Essai Proctor')}>Imprimer / PDF</button>
                  </div>
                  {modifie ? <p className="muted" style={{ margin: 0 }}>Enregistrez pour mettre l’aperçu à jour.</p> : null}
                </section>
                <div className="beton-rapport-apercu"><ProctorRapportDocument ref={docRef} pv={{ ...pv, courbe_type: f.courbe_type === '2' ? 2 : 1 }} qr={qr} /></div>
              </>
            )
          ) : null}
        </>
      )}
    </ModuleEntityShell>
  )
}
