import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { betonApi, type BetonSignataire, type BetonSignataires, type BetonCommentaire, type BetonCommentairePayload, type BetonLieu, type BetonOptions, type BetonReferentiel, type BetonReferentielType } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import Modal from '../../components/Modal'
import BetonTabs from './BetonTabs'
import CircuitEditor from '../../components/circuit/CircuitEditor'

const VIDE: BetonCommentairePayload = {
  code: '', libelle: '', type_controle: 'CP', classe_beton: null, age_valeur: 28, age_unite: 'J', valeur_min: 0, valeur_max: 0, position: null, actif: true,
}

type Vue = 'commentaires' | 'lieux' | 'entreprise' | 'livreur' | 'dimension' | 'circuit' | 'signataires'
const VUES: Array<[Vue, string]> = [['commentaires', 'Commentaires automatiques'], ['lieux', 'Lieux de prélèvement'], ['entreprise', 'Entreprises'],
  ['livreur', 'Livreurs de béton'], ['dimension', 'Dimensions nominales'], ['circuit', 'Circuit de validation'], ['signataires', 'Signataires']]
const TABLES: Record<BetonReferentielType, { un: string; exemple: string }> = {
  entreprise: { un: 'Nouvelle entreprise', exemple: 'SOLAFAK' },
  livreur: { un: 'Nouveau livreur', exemple: 'SPAB' },
  dimension: { un: 'Nouvelle dimension', exemple: '110*220' },
}

/** Contrôle de béton — paramétrage : commentaires automatiques (par critères) et lieux de prélèvement. */
export default function BetonParametragePage() {
  const [vue, setVue] = useState<Vue>('commentaires')
  const { data: options } = useQuery({ queryKey: ['beton', 'options'], queryFn: betonApi.options })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Paramétrage du contrôle de béton"
      subtitle="Le commentaire d’un PV est choisi d’après le type de contrôle, la classe, l’âge et la résistance moyenne, dès que toutes les éprouvettes d’un âge sont validées."
    >
      <BetonTabs />
      <div className="crud-actions" style={{ marginBottom: '0.75rem', flexWrap: 'wrap' }}>
        {VUES.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={vue === k} className={`beton-type${vue === k ? ' beton-type--active' : ''}`} onClick={() => setVue(k)}>{label}</button>
        ))}
      </div>
      {vue === 'commentaires' ? <Commentaires options={options} /> : vue === 'lieux' ? <Lieux /> : vue === 'circuit' ? <CircuitEditor module="beton" /> : vue === 'signataires' ? <Signataires options={options} /> : <Table key={vue} type={vue} />}
    </ModuleEntityShell>
  )
}

function Commentaires({ options }: { options?: BetonOptions }) {
  const qc = useQueryClient()
  const [type, setType] = useState('')
  const [classe, setClasse] = useState('')
  const [recherche, setRecherche] = useState('')
  const [editing, setEditing] = useState<BetonCommentaire | 'new' | null>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['beton', 'commentaires'], queryFn: betonApi.commentaires })
  const peutModifier = data?.peut_modifier ?? false
  const all = useMemo(() => data?.data ?? [], [data])
  const classes = useMemo(() => [...new Set(all.map((c) => c.classe_beton).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })), [all])
  const terme = recherche.trim().toLowerCase()
  const rows = all.filter((c) =>
    (!type || c.type_controle === type)
    && (!classe || c.classe_beton === classe)
    && (!terme || c.code.toLowerCase().includes(terme) || c.libelle.toLowerCase().includes(terme)))

  const refresh = () => qc.invalidateQueries({ queryKey: ['beton', 'commentaires'] })
  const remove = useMutation({ mutationFn: (id: number) => betonApi.supprimerCommentaire(id), onSuccess: refresh })
  const toggle = useMutation({
    mutationFn: (c: BetonCommentaire) => betonApi.modifierCommentaire(c.id, { ...payloadOf(c), actif: !c.actif }),
    onSuccess: refresh,
  })

  return (
    <>
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', alignItems: 'end' }}>
          <label className="form-group">
            Type de contrôle
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Tous</option>
              {(options?.types_controle ?? []).map((t) => <option key={t.value} value={t.value}>{t.value} — {t.label}</option>)}
            </select>
          </label>
          <label className="form-group">
            Classe de béton
            <select value={classe} onChange={(e) => setClasse(e.target.value)}>
              <option value="">Toutes</option>
              {classes.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="form-group">
            Recherche
            <input type="search" value={recherche} placeholder="Code ou texte" onChange={(e) => setRecherche(e.target.value)} />
          </label>
          {peutModifier ? (
            <div className="form-group">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>Nouveau commentaire</button>
            </div>
          ) : null}
        </div>
      </section>

      {error ? <p className="error">{(error as Error).message}</p> : null}
      {remove.error ? <p className="error">{(remove.error as Error).message}</p> : null}
      {toggle.error ? <p className="error">{(toggle.error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th>Code</th><th>Type</th><th>Classe</th><th>Âge</th>
                  <th className="data-table__num" title="Résistance minimale (MPa)">R min</th><th className="data-table__num" title="Résistance maximale (MPa)">R max</th>
                  <th>Position</th><th>Commentaire</th>{peutModifier ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={9} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun commentaire pour ces critères.</td></tr>
                ) : rows.map((c) => {
                  const sansPlage = c.valeur_min === 0 && c.valeur_max === 0
                  return (
                    <tr key={c.id} style={c.actif ? undefined : { opacity: 0.55 }}>
                      <td><span className="code-badge">{c.code}</span></td>
                      <td title={c.type_controle_label}>{c.type_controle}</td>
                      <td>{c.classe_beton ?? 'Toutes'}</td>
                      <td>{c.age_valeur === 0 ? 'Tous' : `${c.age_valeur} ${c.age_unite === 'H' ? 'h' : 'j'}`}</td>
                      <td className="data-table__num">{sansPlage ? '—' : c.valeur_min}</td>
                      <td className="data-table__num">{sansPlage ? '—' : c.valeur_max}</td>
                      <td>{c.position ?? '—'}</td>
                      <td className="beton-commentaire-cell">{c.libelle}</td>
                      {peutModifier ? (
                        <td className="data-table__actions">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(c)}>Modifier</button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>{c.actif ? 'Désactiver' : 'Activer'}</button>
                          <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => { if (window.confirm(`Supprimer le commentaire ${c.code} ?`)) remove.mutate(c.id) }}>Supprimer</button>
                        </td>
                      ) : null}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="muted" style={{ marginTop: '0.5rem' }}>{rows.length} commentaire(s) sur {all.length}.</p>

      {editing && options ? (
        <CommentaireModal
          commentaire={editing === 'new' ? null : editing}
          options={options}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh() }}
        />
      ) : null}
    </>
  )
}

function payloadOf(c: BetonCommentaire): BetonCommentairePayload {
  return {
    code: c.code, libelle: c.libelle, type_controle: c.type_controle, classe_beton: c.classe_beton, age_valeur: c.age_valeur,
    age_unite: c.age_unite, valeur_min: c.valeur_min, valeur_max: c.valeur_max, position: c.position, actif: c.actif,
  }
}

function CommentaireModal({ commentaire, options, onClose, onSaved }: {
  commentaire: BetonCommentaire | null
  options: BetonOptions
  onClose: () => void
  onSaved: () => void
}) {
  const [f, setF] = useState<BetonCommentairePayload>(commentaire ? payloadOf(commentaire) : VIDE)
  const set = <K extends keyof BetonCommentairePayload>(k: K, v: BetonCommentairePayload[K]) => setF((cur) => ({ ...cur, [k]: v }))
  const nombre = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0)
  const save = useMutation({
    mutationFn: () => (commentaire ? betonApi.modifierCommentaire(commentaire.id, f) : betonApi.creerCommentaire(f)),
    onSuccess: onSaved,
  })

  return (
    <Modal title={commentaire ? `Modifier le commentaire ${commentaire.code}` : 'Nouveau commentaire béton'} onClose={onClose} size="wide">
      <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <label className="form-group">
          Code *
          <input value={f.code} maxLength={60} onChange={(e) => set('code', e.target.value)} placeholder="com01_B25_28" />
        </label>
        <label className="form-group">
          Type de contrôle *
          <select value={f.type_controle} onChange={(e) => set('type_controle', e.target.value)}>
            {options.types_controle.map((t) => <option key={t.value} value={t.value}>{t.value} — {t.label}</option>)}
          </select>
        </label>
        <label className="form-group">
          Classe de béton
          <input list="beton-param-classes" value={f.classe_beton ?? ''} maxLength={40} placeholder="Toutes" onChange={(e) => set('classe_beton', e.target.value || null)} />
          <datalist id="beton-param-classes">{options.classes.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="form-group">
          Âge (0 = tous les âges)
          <input type="number" min={0} max={9999} value={f.age_valeur} onChange={(e) => set('age_valeur', Math.max(0, Number(e.target.value) || 0))} />
        </label>
        <label className="form-group">
          Unité de l’âge
          <select value={f.age_unite} onChange={(e) => set('age_unite', e.target.value as 'J' | 'H')}>
            <option value="J">jours</option>
            <option value="H">heures</option>
          </select>
        </label>
        <label className="form-group">
          Résistance minimale (MPa)
          <input inputMode="decimal" defaultValue={f.valeur_min} onChange={(e) => set('valeur_min', nombre(e.target.value))} />
        </label>
        <label className="form-group">
          Résistance maximale (MPa)
          <input inputMode="decimal" defaultValue={f.valeur_max} onChange={(e) => set('valeur_max', nombre(e.target.value))} />
        </label>
        <label className="form-group">
          Position
          <input value={f.position ?? ''} maxLength={20} onChange={(e) => set('position', e.target.value || null)} />
        </label>
      </div>
      <p className="muted" style={{ margin: '0.25rem 0 0.5rem' }}>Résistance minimale et maximale à 0 : le commentaire s’applique quelle que soit la résistance.</p>
      <label className="form-group">
        Commentaire *
        <textarea rows={4} value={f.libelle} maxLength={2000} onChange={(e) => set('libelle', e.target.value)} />
      </label>
      <p className="muted" style={{ margin: '0.25rem 0 0.5rem' }}>
        La résistance moyenne est insérée devant « (± … ) » ; on peut aussi écrire {'{resistance}'} à l’endroit voulu.
      </p>
      <label className="form-group" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.5rem' }}>
        <input type="checkbox" checked={f.actif} onChange={(e) => set('actif', e.target.checked)} style={{ width: 'auto' }} />
        Actif
      </label>

      {save.error ? <p className="error">{(save.error as Error).message}</p> : null}
      <div className="crud-actions" style={{ justifyContent: 'flex-end', marginTop: '0.75rem' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Annuler</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending || !f.code.trim() || !f.libelle.trim()} onClick={() => save.mutate()}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </Modal>
  )
}

function Lieux() {
  const qc = useQueryClient()
  const [nouveau, setNouveau] = useState('')
  const [recherche, setRecherche] = useState('')
  const [editing, setEditing] = useState<{ id: number; libelle: string } | null>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['beton', 'lieux'], queryFn: betonApi.lieux })
  const peutModifier = data?.peut_modifier ?? false
  const all = useMemo(() => data?.data ?? [], [data])
  const terme = recherche.trim().toLowerCase()
  const rows = all.filter((l) => !terme || l.libelle.toLowerCase().includes(terme))

  // La liste des lieux alimente aussi la saisie du PV (options).
  const refresh = () => qc.invalidateQueries({ queryKey: ['beton'] })
  const add = useMutation({ mutationFn: () => betonApi.creerLieu(nouveau.trim()), onSuccess: () => { setNouveau(''); refresh() } })
  const update = useMutation({
    mutationFn: (l: BetonLieu) => betonApi.modifierLieu(l.id, { libelle: l.libelle, actif: l.actif }),
    onSuccess: () => { setEditing(null); refresh() },
  })
  const remove = useMutation({ mutationFn: (id: number) => betonApi.supprimerLieu(id), onSuccess: refresh })
  const erreur = error ?? add.error ?? update.error ?? remove.error

  return (
    <>
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', alignItems: 'end' }}>
          <label className="form-group">
            Recherche
            <input type="search" value={recherche} placeholder="Poteaux, PH, voile…" onChange={(e) => setRecherche(e.target.value)} />
          </label>
          {peutModifier ? (
            <form className="form-group" onSubmit={(e) => { e.preventDefault(); if (nouveau.trim()) add.mutate() }}>
              <label htmlFor="beton-nouveau-lieu">Nouveau lieu</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input id="beton-nouveau-lieu" value={nouveau} maxLength={160} placeholder="Dalle terrasse" onChange={(e) => setNouveau(e.target.value)} />
                <button type="submit" className="btn btn-primary btn-sm" disabled={add.isPending || !nouveau.trim()}>Ajouter</button>
              </div>
            </form>
          ) : null}
        </div>
      </section>

      {erreur ? <p className="error">{(erreur as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr><th>Lieu</th><th>État</th>{peutModifier ? <th aria-label="Actions" /> : null}</tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={3} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Aucun lieu.</td></tr>
                ) : rows.map((l) => (
                  <tr key={l.id} style={l.actif ? undefined : { opacity: 0.55 }}>
                    <td>
                      {editing?.id === l.id ? (
                        <input value={editing.libelle} maxLength={160} aria-label="Libellé du lieu" autoFocus onChange={(e) => setEditing({ id: l.id, libelle: e.target.value })} />
                      ) : l.libelle}
                    </td>
                    <td>{l.actif ? 'Proposé à la saisie' : 'Masqué'}</td>
                    {peutModifier ? (
                      <td className="data-table__actions">
                        {editing?.id === l.id ? (
                          <>
                            <button type="button" className="btn btn-primary btn-sm" disabled={update.isPending || !editing.libelle.trim()} onClick={() => update.mutate({ ...l, libelle: editing.libelle.trim() })}>Enregistrer</button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Annuler</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing({ id: l.id, libelle: l.libelle })}>Renommer</button>
                            <button type="button" className="btn btn-secondary btn-sm" disabled={update.isPending} onClick={() => update.mutate({ ...l, actif: !l.actif })}>{l.actif ? 'Masquer' : 'Proposer'}</button>
                            <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => { if (window.confirm(`Supprimer le lieu « ${l.libelle} » ? Les PV déjà saisis gardent leur lieu.`)) remove.mutate(l.id) }}>Supprimer</button>
                          </>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="muted" style={{ marginTop: '0.5rem' }}>{rows.length} lieu(x) sur {all.length}. Le lieu reste modifiable librement dans le PV.</p>
    </>
  )
}

/** Table de référence du PV (entreprises, livreurs, dimensions) : ajout, renommage, masquage, suppression. */
function Table({ type }: { type: BetonReferentielType }) {
  const qc = useQueryClient()
  const [nouveau, setNouveau] = useState('')
  const [editing, setEditing] = useState<{ id: number; libelle: string } | null>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['beton', 'referentiels'], queryFn: betonApi.referentiels })
  const rows = useMemo(() => (data?.data ?? []).filter((r) => r.type === type), [data, type])
  const refresh = () => qc.invalidateQueries({ queryKey: ['beton'] })
  const add = useMutation({ mutationFn: () => betonApi.creerReferentiel(type, nouveau.trim()), onSuccess: () => { setNouveau(''); refresh() } })
  const update = useMutation({
    mutationFn: (r: BetonReferentiel) => betonApi.modifierReferentiel(r.id, { libelle: r.libelle, actif: r.actif }),
    onSuccess: () => { setEditing(null); refresh() },
  })
  const remove = useMutation({ mutationFn: (id: number) => betonApi.supprimerReferentiel(id), onSuccess: refresh })
  const erreur = error ?? add.error ?? update.error ?? remove.error

  return (
    <>
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <form className="form-group" style={{ maxWidth: '32rem' }} onSubmit={(e) => { e.preventDefault(); if (nouveau.trim()) add.mutate() }}>
          <label htmlFor="beton-nouvelle-valeur">{TABLES[type].un}</label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input id="beton-nouvelle-valeur" value={nouveau} maxLength={160} placeholder={TABLES[type].exemple} onChange={(e) => setNouveau(e.target.value)} />
            <button type="submit" className="btn btn-primary btn-sm" disabled={add.isPending || !nouveau.trim()}>Ajouter</button>
          </div>
        </form>
      </section>
      {erreur ? <p className="error">{(erreur as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead><tr><th>Libellé</th><th>État</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={3} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>Table vide : ajoutez une première valeur.</td></tr>
                ) : rows.map((r) => (
                  <tr key={r.id} style={r.actif ? undefined : { opacity: 0.55 }}>
                    <td>
                      {editing?.id === r.id ? (
                        <input value={editing.libelle} maxLength={160} aria-label="Libellé" autoFocus onChange={(e) => setEditing({ id: r.id, libelle: e.target.value })} />
                      ) : r.libelle}
                    </td>
                    <td>{r.actif ? 'Proposé à la saisie' : 'Masqué'}</td>
                    <td className="data-table__actions">
                      {editing?.id === r.id ? (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" disabled={update.isPending || !editing.libelle.trim()} onClick={() => update.mutate({ ...r, libelle: editing.libelle.trim() })}>Enregistrer</button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Annuler</button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing({ id: r.id, libelle: r.libelle })}>Modifier</button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={update.isPending} onClick={() => update.mutate({ ...r, actif: !r.actif })}>{r.actif ? 'Masquer' : 'Proposer'}</button>
                          <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => { if (window.confirm(`Supprimer « ${r.libelle} » ? Les PV déjà saisis gardent leur valeur.`)) remove.mutate(r.id) }}>Supprimer</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="muted" style={{ marginTop: '0.5rem' }}>Ces valeurs sont proposées à la saisie du PV, où un bouton « + » permet aussi d’en ajouter.</p>
    </>
  )
}

const PAGES: Array<['page1' | 'page2', string]> = [['page1', 'Page 1 — page de garde'], ['page2', 'Page 2 — résultats']]
const SIGNATAIRE_VIDE: BetonSignataire = { fonction: '', nom: '', date_depot: '', signature: '' }

/** Réduit l'image de signature (600 px de large au plus) et la rend en PNG, pour qu'elle reste légère à enregistrer et à imprimer. */
function lireSignature(fichier: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fichier)
    const img = new Image()
    img.onload = () => {
      const echelle = Math.min(1, 600 / img.width)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.width * echelle))
      canvas.height = Math.max(1, Math.round(img.height * echelle))
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible : choisissez un fichier PNG ou JPEG.')) }
    img.src = url
  })
}

/**
 * Signataires des rapports, par centre : fonction, nom et date de dépôt de la signature. Ces trois informations
 * sont imprimées sous la signature et contenues dans le QR code de la page.
 */
function Signataires({ options }: { options?: BetonOptions }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['beton', 'signataires'], queryFn: betonApi.signataires })
  const [edition, setEdition] = useState<BetonSignataires | null>(null)
  const valeurs = edition ?? data?.signataires ?? {}
  const peutModifier = data?.peut_modifier ?? false
  const save = useMutation({
    mutationFn: () => betonApi.modifierSignataires(valeurs),
    onSuccess: () => { setEdition(null); qc.invalidateQueries({ queryKey: ['beton'] }) },
  })
  const centres: Array<{ cle: string; titre: string }> = [
    { cle: 'defaut', titre: 'Par défaut (centres sans signataire propre, PV sans centre)' },
    ...(options?.centres ?? []).map((c) => ({ cle: String(c.id), titre: `Centre ${c.code} — ${c.name}` })),
  ]
  const [erreurImage, setErreurImage] = useState('')
  const importer = (cle: string, page: 'page1' | 'page2', fichier: File | undefined) => {
    if (!fichier) return
    setErreurImage('')
    lireSignature(fichier).then((signature) => maj(cle, page, { signature })).catch((e: Error) => setErreurImage(e.message))
  }
  const maj = (cle: string, page: 'page1' | 'page2', patch: Partial<BetonSignataire>) => setEdition({
    ...valeurs,
    [cle]: {
      page1: valeurs[cle]?.page1 ?? SIGNATAIRE_VIDE,
      page2: valeurs[cle]?.page2 ?? SIGNATAIRE_VIDE,
      [page]: { ...SIGNATAIRE_VIDE, ...valeurs[cle]?.[page], ...patch },
    },
  })

  if (isLoading) return <p className="muted">Chargement…</p>
  return (
    <>
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {save.error ? <p className="error">{(save.error as Error).message}</p> : null}
      {erreurImage ? <p className="error" role="alert">{erreurImage}</p> : null}
      <p className="muted" style={{ marginTop: 0 }}>
        Pour chaque centre, indiquez la fonction, le nom, la date de dépôt et l’image de la signature des deux signataires. L’image est placée dans la zone de signature du rapport. Ces informations figurent sous la signature
        et dans le QR code de la page, dès que le rapport est à un statut qui autorise l’impression. Un centre sans nom renseigné reprend le signataire par défaut.
      </p>
      {centres.map((c) => (
        <section className="card" key={c.cle} style={{ padding: '0.85rem 1rem', marginBottom: '0.75rem' }}>
          <h3 className="ds-form-section__title">{c.titre}</h3>
          {PAGES.map(([page, titre]) => {
            const v = valeurs[c.cle]?.[page] ?? SIGNATAIRE_VIDE
            return (
              <div className="form-grid-2" key={page} style={{ gridTemplateColumns: '11rem repeat(auto-fit, minmax(180px, 1fr))', alignItems: 'end' }}>
                <strong style={{ paddingBottom: '0.55rem' }}>{titre}</strong>
                <label className="form-group">Fonction<input value={v.fonction} maxLength={120} disabled={!peutModifier} placeholder={page === 'page1' ? 'Responsable Contrôle Technique' : 'Chef Division Laboratoire'} onChange={(e) => maj(c.cle, page, { fonction: e.target.value })} /></label>
                <label className="form-group">Nom<input value={v.nom} maxLength={120} disabled={!peutModifier} placeholder={page === 'page1' ? 'F. Hajjami' : 'A. Bri'} onChange={(e) => maj(c.cle, page, { nom: e.target.value })} /></label>
                <label className="form-group">Date de dépôt de la signature<input type="date" value={v.date_depot} disabled={!peutModifier} onChange={(e) => maj(c.cle, page, { date_depot: e.target.value })} /></label>
                <div className="form-group">
                  <span>Image de la signature</span>
                  <div className="beton-signature-import">
                    {v.signature ? <img src={v.signature} alt={`Signature de ${v.nom || 'ce responsable'}`} /> : <span className="muted">Aucune image</span>}
                    {peutModifier ? (
                      <>
                        <label className="btn btn-secondary btn-sm">
                          {v.signature ? 'Remplacer' : 'Importer'}
                          <input type="file" accept="image/png,image/jpeg" hidden aria-label={`Importer la signature — ${c.titre}, ${titre}`} onChange={(e) => { importer(c.cle, page, e.target.files?.[0]); e.target.value = '' }} />
                        </label>
                        {v.signature ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => maj(c.cle, page, { signature: '' })}>Retirer</button> : null}
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </section>
      ))}
      {peutModifier ? (
        <div className="crud-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={!edition || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Enregistrement…' : 'Enregistrer les signataires'}</button>
          {edition ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdition(null)}>Annuler</button> : null}
        </div>
      ) : null}
    </>
  )
}
