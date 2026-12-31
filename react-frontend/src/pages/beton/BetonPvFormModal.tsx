import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  betonApi, clientsApi, sitesApi,
  type BetonAffaissementLigne, type BetonCompositionLigne, type BetonImputation, type BetonOptions, type BetonPv, type BetonPvPayload,
  type BetonReferentielType, type BetonTypeEssai,
} from '../../api/client'
import Modal from '../../components/Modal'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { dateEssaiBeton, dureeBetonSecondes, receptionBetonProposee } from '../../lib/betonCalc'
import { formatAppDate } from '../../lib/appLocale'

/** Âge d'une éprouvette, saisi en jours et en heures (7 j 8 h). */
type AgeRow = { jours: number; heures: number }
type Onglet = 'signaletique' | 'conservation' | 'imputation'

const DEFAULT_AGES: AgeRow[] = [7, 7, 7, 28, 28, 28].map((a) => ({ jours: a, heures: 0 }))
const ONGLETS: Array<[Onglet, string]> = [['signaletique', 'Signalétique'], ['conservation', 'Conservation des échantillons / Slump'], ['imputation', 'Imputation']]
const today = () => new Date().toISOString().slice(0, 10)
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))

/** Durée « JJ HH MM SS » : quatre cases, enregistrées en une seule valeur. */
function DureeInput({ label, value, onChange, disabled, requis }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; requis?: boolean }) {
  // Les quatre cases gardent ce qui est tapé (sinon « 1 » devenait « 01 » et le second chiffre était refusé).
  const [parts, setParts] = useState<string[]>(() => /^\s*(\d{1,3})\D+(\d{1,2})\D+(\d{1,2})\D+(\d{1,2})\s*$/.exec(value)?.slice(1) ?? ['', '', '', ''])
  const set = (i: number, v: string) => {
    const next = parts.map((p, j) => (j === i ? v.replace(/\D/g, '').slice(0, i === 0 ? 3 : 2) : p))
    setParts(next)
    onChange(next.every((p) => p === '') ? '' : next.map((p) => (p === '' ? '00' : p.padStart(2, '0'))).join(' '))
  }
  // En quittant une case, on complète à deux chiffres (« 5 » → « 05 »).
  const completer = () => { if (parts.some((p) => p !== '')) setParts(parts.map((p) => (p === '' ? '00' : p.padStart(2, '0')))) }
  return (
    <div className="form-group">
      <span>{label}{requis ? ' *' : ''}</span>
      <div className="beton-duree" role="group" aria-label={label}>
        {['JJ', 'HH', 'MM', 'SS'].map((u, i) => (
          <label key={u}>
            <input inputMode="numeric" value={parts[i]} placeholder="00" disabled={disabled} aria-label={`${label} — ${u}`} maxLength={i === 0 ? 3 : 2} onChange={(e) => set(i, e.target.value)} onBlur={completer} />
            <span>{u}</span>
          </label>
        ))}
      </div>
    </div>
  )
}

/** Création / modification d'un PV béton, en trois onglets comme la fiche du laboratoire. */
export default function BetonPvFormModal({ pv, options, onClose, onSaved }: {
  pv: BetonPv | null
  options: BetonOptions
  onClose: () => void
  onSaved: () => void
}) {
  const qc = useQueryClient()
  const verrouille = !!pv?.verrouille
  const [onglet, setOnglet] = useState<Onglet>('signaletique')
  const [essaye, setEssaye] = useState(false)
  const [f, setF] = useState({
    numero_pv: pv?.numero_pv ?? '',
    type_essai: (pv?.type_essai ?? 'compression') as BetonTypeEssai,
    antidate: pv?.antidate ?? false,
    nature_controle: pv?.nature_controle ?? 'prelevement',
    type_beton: pv?.type_beton ?? 'compose',
    client_id: pv?.client ? String(pv.client.id) : '',
    site_id: pv?.chantier ? String(pv.chantier.id) : '',
    lab_centre_group_id: pv?.centre ? String(pv.centre.id) : '',
    technicien_id: pv?.technicien ? String(pv.technicien.id) : '',
    entreprise: pv?.entreprise ?? '',
    classe_beton: pv?.classe_beton ?? '',
    classe_beton_rapport: pv?.classe_beton_rapport ?? '',
    dimension_nominale: pv?.dimension_nominale ?? options.dimensions[0] ?? '160*320',
    date_prelevement: pv?.date_prelevement ?? today(),
    heure_coulage: pv?.heure_coulage?.slice(0, 5) ?? '',
    lieu: pv?.lieu ?? '',
    temperature_beton: pv?.temperature_beton != null ? String(pv.temperature_beton) : '',
    temperature_ambiante: pv?.temperature_ambiante != null ? String(pv.temperature_ambiante) : '',
    affaissement_type: pv?.affaissement_type ?? 'reel',
    affaissement: pv?.affaissement != null ? String(pv.affaissement) : '',
    nombre_st: pv?.nombre_st != null ? String(pv.nombre_st) : '',
    notes: pv?.notes ?? '',
  })
  const [ages, setAges] = useState<AgeRow[]>(
    pv?.eprouvettes?.length ? pv.eprouvettes.map((e) => (e.age_unite === 'H' ? { jours: 0, heures: e.age_valeur } : { jours: e.age_valeur, heures: e.age_heures ?? 0 })) : DEFAULT_AGES,
  )
  const [infos, setInfos] = useState<Record<string, string>>({ ...options.rapport_infos_defaut, ...(pv?.rapport_infos ?? {}) })
  const [composition, setComposition] = useState<Record<string, BetonCompositionLigne>>(Array.isArray(pv?.composition) ? {} : { ...(pv?.composition ?? {}) })
  const [affaissements, setAffaissements] = useState<BetonAffaissementLigne[]>(pv?.affaissements ?? [])
  const [imputations, setImputations] = useState<BetonImputation[]>(pv?.imputations?.length ? pv.imputations : [{ lieu: '', immeuble: '' }])
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((cur) => ({ ...cur, [k]: v }))
  const setInfo = (k: string, v: string) => setInfos((cur) => ({ ...cur, [k]: v }))

  const { data: clients } = useQuery({ queryKey: ['clients', 'beton'], queryFn: () => clientsApi.options() })
  const { data: sites } = useQuery({
    queryKey: ['sites', 'beton', f.client_id],
    queryFn: () => sitesApi.options({ client_id: Number(f.client_id) }),
    enabled: f.client_id !== '',
  })
  const clientOptions = useMemo(() => {
    const rows = (Array.isArray(clients) ? clients : (clients as { data?: Array<{ id: number; name: string }> } | undefined)?.data) ?? []
    return rows.map((c) => ({ id: String(c.id), label: c.name }))
  }, [clients])

  const convenance = f.type_essai === 'convenance'
  const livre = f.type_beton === 'livre'
  // Composition : saisie pour un béton composé, et toujours en convenance ; grisée sinon (livré, confectionné par l'entreprise).
  const compositionActive = convenance || f.type_beton === 'compose'
  const nbSt = convenance ? Math.max(0, Math.min(60, Number(f.nombre_st) || 0)) : 0
  const lignesSt = Array.from({ length: nbSt }, (_, i) => affaissements[i] ?? { st: `ST${i + 1}`, heure: '', affaissement: '' })
  const receptionProposee = receptionBetonProposee(f.date_prelevement, f.heure_coulage, infos.duree_avant_demoulage ?? '')

  const setNombre = (n: number) => {
    const count = Math.max(1, Math.min(60, n || 1))
    setAges((cur) => {
      if (count <= cur.length) return cur.slice(0, count)
      const last = cur[cur.length - 1] ?? { jours: 28, heures: 0 }
      return [...cur, ...Array.from({ length: count - cur.length }, () => ({ ...last }))]
    })
  }
  const choisirClient = (v: string) => {
    const nom = clientOptions.find((c) => c.id === v)?.label ?? ''
    const ancien = clientOptions.find((c) => c.id === f.client_id)?.label ?? ''
    // L'entreprise reprend le client tant qu'elle n'a pas été modifiée à la main.
    setF((c) => ({ ...c, client_id: v, site_id: '', entreprise: c.entreprise === '' || c.entreprise === ancien ? nom : c.entreprise }))
  }
  const choisirClasse = (v: string) => setF((c) => ({ ...c, classe_beton: v, classe_beton_rapport: c.classe_beton_rapport === '' || c.classe_beton_rapport === c.classe_beton ? v : c.classe_beton_rapport }))

  const ajouterReferentiel = useMutation({
    mutationFn: (v: { type: BetonReferentielType; libelle: string }) => betonApi.creerReferentiel(v.type, v.libelle),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['beton', 'options'] }),
  })
  const BoutonTable = ({ type, valeur, liste, titre }: { type: BetonReferentielType; valeur: string; liste: string[]; titre: string }) => (
    <button
      type="button" className="btn btn-secondary btn-sm beton-ajout" title={titre} aria-label={titre}
      disabled={verrouille || ajouterReferentiel.isPending || valeur.trim() === '' || liste.includes(valeur.trim())}
      onClick={() => ajouterReferentiel.mutate({ type, libelle: valeur.trim() })}
    >+</button>
  )

  const manquants = [
    !f.numero_pv.trim() && 'N° PV',
    !f.date_prelevement && 'Date de prélèvement',
    !f.lieu.trim() && 'Lieu de prélèvement',
    !f.classe_beton.trim() && 'Classe de béton',
    !f.classe_beton_rapport.trim() && 'Classe béton rapport',
    !f.nature_controle && 'Type de contrôle',
    !(infos.methode_serrage ?? '').trim() && 'Méthode de serrage',
    !f.type_beton && 'Type de béton',
    f.affaissement_type === 'reel' && f.affaissement.trim() === '' && 'Affaissement réel (mm)',
    !(infos.type_echantillon ?? '').trim() && 'Type d’échantillon',
    !f.dimension_nominale.trim() && 'Dimension nominale',
    !(infos.preparation_faces ?? '').trim() && 'Méthode de préparation',
    dureeBetonSecondes(infos.duree_avant_demoulage) === null && 'Durée de conservation avant démoulage (JJ HH MM SS)',
  ].filter(Boolean) as string[]

  const save = useMutation({
    mutationFn: () => {
      const payload: BetonPvPayload = {
        numero_pv: f.numero_pv.trim(),
        type_essai: f.type_essai,
        antidate: f.type_essai === 'compression' && f.antidate,
        nature_controle: f.nature_controle,
        type_beton: f.type_beton,
        client_id: f.client_id ? Number(f.client_id) : null,
        site_id: f.site_id ? Number(f.site_id) : null,
        lab_centre_group_id: f.lab_centre_group_id ? Number(f.lab_centre_group_id) : null,
        technicien_id: f.technicien_id ? Number(f.technicien_id) : null,
        entreprise: f.entreprise || null,
        classe_beton: f.classe_beton || null,
        classe_beton_rapport: f.classe_beton_rapport || null,
        dimension_nominale: f.dimension_nominale || null,
        date_prelevement: f.date_prelevement,
        heure_coulage: f.heure_coulage || null,
        lieu: f.lieu || null,
        temperature_beton: num(f.temperature_beton),
        temperature_ambiante: num(f.temperature_ambiante),
        affaissement_type: f.affaissement_type,
        affaissement: num(f.affaissement),
        nombre_st: convenance ? nbSt : null,
        affaissements: lignesSt,
        composition: compositionActive ? composition : {},
        imputations,
        notes: f.notes || null,
        rapport_infos: livre ? infos : { ...infos, fournisseur: '' },
        eprouvettes: ages.map((a) => ({ age_valeur: a.jours, age_unite: 'J' as const, age_heures: a.heures })),
      }
      return pv ? betonApi.modifierPv(pv.id, payload) : betonApi.creerPv(payload)
    },
    onSuccess: onSaved,
  })
  const enregistrer = () => {
    setEssaye(true)
    if (manquants.length === 0) save.mutate()
  }

  return (
    <Modal title={pv ? `${verrouille ? 'PV' : 'Modifier le PV'} ${pv.numero_pv}` : 'Nouveau PV de prélèvement béton'} onClose={onClose} size="xl">
      {verrouille ? <p className="beton-message" role="status">Ce PV est verrouillé : un de ses rapports est au statut 30 (à imprimer). Ses champs ne sont plus modifiables.</p> : null}
      <div className="mission-task-list__filters" role="tablist" aria-label="Parties du PV" style={{ marginBottom: '0.75rem' }}>
        {ONGLETS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={onglet === k} className={`beton-type${onglet === k ? ' beton-type--active' : ''}`} onClick={() => setOnglet(k)}>{label}</button>
        ))}
      </div>

      <fieldset disabled={verrouille} className="beton-fieldset">
        {onglet === 'signaletique' ? (
          <>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
              <label className="form-group">
                N° PV *
                <input value={f.numero_pv} maxLength={60} onChange={(e) => set('numero_pv', e.target.value)} placeholder="0556677" />
              </label>
              <label className="form-group">
                Date de prélèvement *
                <input type="date" value={f.date_prelevement} onChange={(e) => set('date_prelevement', e.target.value)} />
              </label>
              <label className="form-group">
                Heure de coulage
                <input type="time" value={f.heure_coulage} onChange={(e) => set('heure_coulage', e.target.value)} />
              </label>
              <label className="form-group">
                Lieu de prélèvement *
                <input value={f.lieu} maxLength={255} onChange={(e) => set('lieu', e.target.value)} placeholder="Saisie libre : Poteaux RDC…" />
              </label>
              <label className="form-group">
                Client
                <SearchableSelect options={clientOptions} value={f.client_id} onChange={(v) => choisirClient(v ? String(v) : '')} placeholder="Choisir un client" emptyLabel="—" />
              </label>
              <label className="form-group">
                Chantier
                <select value={f.site_id} disabled={!f.client_id} onChange={(e) => set('site_id', e.target.value)}>
                  <option value="">—</option>
                  {(sites ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="form-group">
                Entreprise
                <span className="beton-champ-table">
                  <input list="beton-entreprises" value={f.entreprise} maxLength={160} onChange={(e) => set('entreprise', e.target.value)} placeholder="Par défaut : le client" />
                  <BoutonTable type="entreprise" valeur={f.entreprise} liste={options.entreprises} titre="Ajouter cette entreprise à la table" />
                </span>
                <datalist id="beton-entreprises">{options.entreprises.map((l) => <option key={l} value={l} />)}</datalist>
              </label>
              <label className="form-group">
                Technicien
                <select value={f.technicien_id} onChange={(e) => set('technicien_id', e.target.value)}>
                  <option value="">—</option>
                  {options.techniciens.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className="form-group">
                Centre
                <select value={f.lab_centre_group_id} onChange={(e) => set('lab_centre_group_id', e.target.value)}>
                  <option value="">—</option>
                  {options.centres.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                </select>
              </label>
            </div>

            <h3 className="ds-form-section__title" style={{ marginTop: '1rem' }}>Type d’essai</h3>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
              <label className="form-group">
                Type d’essai *
                <select value={f.type_essai} onChange={(e) => set('type_essai', e.target.value as BetonTypeEssai)}>
                  {options.types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
              <label className="form-group">
                Type de contrôle *
                <select value={f.nature_controle} onChange={(e) => set('nature_controle', e.target.value)}>
                  {options.natures_controle.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
              <label className="form-group">
                Méthode de serrage *
                <select value={infos.methode_serrage ?? ''} onChange={(e) => setInfo('methode_serrage', e.target.value)}>
                  {[...new Set([...options.methodes_serrage, infos.methode_serrage ?? ''])].filter(Boolean).map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              {f.type_essai === 'compression' ? (
                <label className="pdf-layout-editor__check" style={{ alignSelf: 'end' }}>
                  <input type="checkbox" checked={f.antidate} onChange={(e) => set('antidate', e.target.checked)} /> Compression antidatée (CPDT)
                </label>
              ) : null}
            </div>

            <h3 className="ds-form-section__title" style={{ marginTop: '1rem' }}>Éprouvettes, température et affaissement</h3>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
              <label className="form-group">
                Nombre d’éprouvettes *
                <input type="number" min={1} max={60} value={ages.length} onChange={(e) => setNombre(Number(e.target.value))} />
              </label>
              {convenance ? (
                <label className="form-group">
                  Nombre de ST
                  <input type="number" min={0} max={60} value={f.nombre_st} onChange={(e) => set('nombre_st', e.target.value)} />
                </label>
              ) : null}
              <label className="form-group">
                Classe de béton *
                <input list="beton-classes" value={f.classe_beton} maxLength={40} onChange={(e) => choisirClasse(e.target.value)} placeholder="B25" />
                <datalist id="beton-classes">{options.classes.map((c) => <option key={c} value={c} />)}</datalist>
              </label>
              <label className="form-group">
                Classe béton rapport *
                <input value={f.classe_beton_rapport} maxLength={60} onChange={(e) => set('classe_beton_rapport', e.target.value)} placeholder="Désignation imprimée" />
              </label>
              <label className="form-group">
                Température du béton (°C)
                <input inputMode="decimal" value={f.temperature_beton} onChange={(e) => set('temperature_beton', e.target.value)} />
              </label>
              <label className="form-group">
                Température ambiante (°C)
                <input inputMode="decimal" value={f.temperature_ambiante} onChange={(e) => set('temperature_ambiante', e.target.value)} />
              </label>
              <div className="form-group">
                <span>Affaissement au cône *</span>
                <div className="beton-radios" role="radiogroup" aria-label="Résultat de l’essai d’affaissement">
                  {options.affaissement_types.map((t) => (
                    <label key={t.value}><input type="radio" name="beton-affaissement" checked={f.affaissement_type === t.value} onChange={() => set('affaissement_type', t.value)} /> {t.label}</label>
                  ))}
                </div>
              </div>
              <label className="form-group">
                Valeur (mm){f.affaissement_type === 'reel' ? ' *' : ''}
                <input inputMode="decimal" value={f.affaissement} onChange={(e) => set('affaissement', e.target.value)} />
              </label>
            </div>

            <h3 className="ds-form-section__title" style={{ marginTop: '1rem' }}>Type de béton *</h3>
            <div className="beton-radios" role="radiogroup" aria-label="Type de béton" style={{ marginBottom: '0.5rem' }}>
              {options.types_beton.map((t) => (
                <label key={t.value}><input type="radio" name="beton-type-beton" checked={f.type_beton === t.value} onChange={() => set('type_beton', t.value)} /> {t.label}</label>
              ))}
            </div>
            {livre ? (
              <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                <label className="form-group">
                  Béton livré par
                  <span className="beton-champ-table">
                    <input list="beton-livreurs" value={infos.fournisseur ?? ''} maxLength={160} onChange={(e) => setInfo('fournisseur', e.target.value)} placeholder="Choisir un livreur" />
                    <BoutonTable type="livreur" valeur={infos.fournisseur ?? ''} liste={options.livreurs} titre="Ajouter ce livreur à la table" />
                  </span>
                  <datalist id="beton-livreurs">{options.livreurs.map((l) => <option key={l} value={l} />)}</datalist>
                </label>
                <label className="form-group">
                  N° BL
                  <input value={infos.numero_bl ?? ''} maxLength={160} onChange={(e) => setInfo('numero_bl', e.target.value)} />
                </label>
              </div>
            ) : null}
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead><tr><th>Matériaux</th><th>Nature</th><th>Par gâchée ou par m³</th></tr></thead>
                <tbody>
                  {options.composition.map((m) => (
                    <tr key={m.value}>
                      <td>{m.label}</td>
                      {(['nature', 'dosage'] as const).map((k) => (
                        <td key={k}>
                          <input
                            value={compositionActive ? composition[m.value]?.[k] ?? '' : ''} disabled={!compositionActive} maxLength={160} aria-label={`${m.label} — ${k === 'nature' ? 'nature' : 'dosage'}`}
                            onChange={(e) => setComposition((cur) => ({ ...cur, [m.value]: { nature: cur[m.value]?.nature ?? '', dosage: cur[m.value]?.dosage ?? '', [k]: e.target.value } }))}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!compositionActive ? <p className="muted" style={{ fontSize: '0.8rem' }}>Béton livré ou confectionné par l’entreprise : la composition n’est pas saisie (sauf en convenance).</p> : null}

            <h3 className="ds-form-section__title" style={{ marginTop: '1rem' }}>Éprouvettes générées</h3>
            <div className="table-wrap beton-eprouvettes">
              <table className="data-table data-table--compact">
                <thead>
                  <tr><th>N° éprouvette</th><th>Âge (jours)</th><th>+ heures</th><th>Date prévue de l’essai</th></tr>
                </thead>
                <tbody>
                  {ages.map((a, i) => {
                    const date = a.jours === 0 && a.heures > 0
                      ? dateEssaiBeton(f.date_prelevement, a.heures, 'H', 0, f.heure_coulage)
                      : dateEssaiBeton(f.date_prelevement, a.jours, 'J', a.heures, f.heure_coulage)
                    return (
                      <tr key={i}>
                        <td className="data-table__code">{(f.numero_pv.trim() || '…')}/{i + 1}</td>
                        <td>
                          <input
                            type="number" min={0} max={9999} value={a.jours} style={{ width: '6rem' }}
                            aria-label={`Âge de l’éprouvette ${i + 1}`}
                            onChange={(e) => setAges((cur) => cur.map((r, j) => (j === i ? { ...r, jours: Math.max(0, Number(e.target.value) || 0) } : r)))}
                          /> j
                        </td>
                        <td>
                          <input
                            type="number" min={0} max={999} value={a.heures} style={{ width: '5rem' }}
                            aria-label={`Heures en plus pour l’éprouvette ${i + 1}`}
                            onChange={(e) => setAges((cur) => cur.map((r, j) => (j === i ? { ...r, heures: Math.max(0, Number(e.target.value) || 0) } : r)))}
                          /> h
                        </td>
                        <td>{date ? formatAppDate(date) : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {pv?.commentaires?.length ? (
              <>
                <h3 className="ds-form-section__title" style={{ marginTop: '1rem' }}>Commentaires générés</h3>
                <ul className="beton-commentaires">
                  {pv.commentaires.map((c) => (
                    <li key={c.id}>
                      <strong>{c.age_label}</strong>
                      {c.resistance_moyenne != null ? <span className="muted"> — moyenne {c.resistance_moyenne} MPa</span> : null}
                      <p>{c.texte ?? 'Aucun commentaire paramétré pour ces critères.'}</p>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <label className="form-group" style={{ marginTop: '0.75rem' }}>
              Notes
              <textarea rows={2} value={f.notes} maxLength={2000} onChange={(e) => set('notes', e.target.value)} />
            </label>
          </>
        ) : null}

        {onglet === 'conservation' ? (
          <>
            <h3 className="ds-form-section__title">Conservation des échantillons avant le démoulage</h3>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
              <label className="form-group">
                Méthode de conservation avant le démoulage
                <input value={infos.conservation_avant_demoulage ?? ''} maxLength={160} onChange={(e) => setInfo('conservation_avant_demoulage', e.target.value)} />
              </label>
              <DureeInput label="Durée de conservation avant le démoulage" requis value={infos.duree_avant_demoulage ?? ''} onChange={(v) => setInfo('duree_avant_demoulage', v)} disabled={verrouille} />
            </div>
            <p className="muted" style={{ fontSize: '0.8rem', margin: '0 0 0.75rem' }}>
              Date de réception proposée : {receptionProposee ? formatAppDate(receptionProposee) : '—'} (prélèvement + durée avant démoulage). Elle reste modifiable dans la fenêtre Réception.
            </p>
            <h3 className="ds-form-section__title">Conservation des échantillons après le démoulage</h3>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
              <label className="form-group">
                Méthode de conservation après le démoulage
                <input value={infos.conservation_apres_demoulage ?? ''} maxLength={160} onChange={(e) => setInfo('conservation_apres_demoulage', e.target.value)} />
              </label>
              <DureeInput label="Durée de conservation après le démoulage" value={infos.duree_apres_demoulage ?? ''} onChange={(v) => setInfo('duree_apres_demoulage', v)} disabled={verrouille} />
              <label className="form-group">
                Plage de température après démoulage
                <input value={infos.plage_temperature ?? ''} maxLength={160} onChange={(e) => setInfo('plage_temperature', e.target.value)} />
              </label>
              <label className="form-group">
                Mode de conservation au labo
                <input value={infos.mode_conservation_labo ?? ''} maxLength={160} onChange={(e) => setInfo('mode_conservation_labo', e.target.value)} />
              </label>
            </div>
            <h3 className="ds-form-section__title" style={{ marginTop: '0.75rem' }}>Échantillons</h3>
            <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <label className="form-group">
                Type d’échantillon *
                <select value={infos.type_echantillon ?? ''} onChange={(e) => setInfo('type_echantillon', e.target.value)}>
                  {[...new Set([...options.types_echantillon, infos.type_echantillon ?? ''])].filter(Boolean).map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label className="form-group">
                Dimension nominale *
                <span className="beton-champ-table">
                  <select value={f.dimension_nominale} onChange={(e) => set('dimension_nominale', e.target.value)}>
                    {[...new Set([...options.dimensions, f.dimension_nominale])].filter(Boolean).map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <button type="button" className="btn btn-secondary btn-sm beton-ajout" title="Ajouter une dimension à la table" aria-label="Ajouter une dimension à la table" disabled={verrouille || ajouterReferentiel.isPending}
                    onClick={() => {
                      const d = window.prompt('Nouvelle dimension nominale (ex. 110*220) :', '')?.trim()
                      if (!d) return
                      set('dimension_nominale', d)
                      if (!options.dimensions.includes(d)) ajouterReferentiel.mutate({ type: 'dimension', libelle: d })
                    }}>+</button>
                </span>
              </label>
              <label className="form-group">
                Méthode de préparation des faces d’appui *
                <select value={infos.preparation_faces ?? ''} onChange={(e) => setInfo('preparation_faces', e.target.value)}>
                  {[...new Set([...options.preparations, infos.preparation_faces ?? ''])].filter(Boolean).map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label className="form-group">
                Confectionnées par
                <input value={infos.confectionne_par ?? ''} maxLength={160} onChange={(e) => setInfo('confectionne_par', e.target.value)} />
              </label>
              <label className="form-group">
                T° de l’essai
                <input value={infos.temperature_essai ?? ''} maxLength={160} onChange={(e) => setInfo('temperature_essai', e.target.value)} />
              </label>
            </div>
            <h3 className="ds-form-section__title" style={{ marginTop: '0.75rem' }}>Suivi des essais d’affaissement</h3>
            {!convenance ? <p className="muted">Disponible pour le type d’essai « Convenance » : le nombre de ST génère les lignes.</p>
              : nbSt === 0 ? <p className="muted">Indiquez le nombre de ST dans l’onglet Signalétique pour générer les lignes.</p> : (
                <div className="table-wrap">
                  <table className="data-table data-table--compact">
                    <thead><tr><th>ST</th><th>Heure (H)</th><th>Affaissement (mm)</th></tr></thead>
                    <tbody>
                      {lignesSt.map((l, i) => (
                        <tr key={i}>
                          {(['st', 'heure', 'affaissement'] as const).map((k) => (
                            <td key={k}>
                              <input
                                value={l[k]} maxLength={40} aria-label={`${k === 'st' ? 'ST' : k === 'heure' ? 'Heure' : 'Affaissement'} — ligne ${i + 1}`}
                                onChange={(e) => setAffaissements(lignesSt.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)))}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </>
        ) : null}

        {onglet === 'imputation' ? (
          <>
            <p className="muted" style={{ marginTop: 0 }}>Un PV peut être imputé à plusieurs emplacements : une ligne par lieu et immeuble. Le lieu de prélèvement de l’onglet Signalétique reste indépendant.</p>
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead><tr><th>N° PV</th><th>Lieu</th><th>Immeuble</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {imputations.map((l, i) => (
                    <tr key={i}>
                      <td className="data-table__code">{f.numero_pv.trim() || '…'}</td>
                      <td><input list="beton-lieux-imputation" value={l.lieu} maxLength={255} aria-label={`Lieu — ligne ${i + 1}`} onChange={(e) => setImputations((cur) => cur.map((r, j) => (j === i ? { ...r, lieu: e.target.value } : r)))} /></td>
                      <td><input value={l.immeuble} maxLength={160} aria-label={`Immeuble — ligne ${i + 1}`} onChange={(e) => setImputations((cur) => cur.map((r, j) => (j === i ? { ...r, immeuble: e.target.value } : r)))} /></td>
                      <td className="data-table__actions">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setImputations((cur) => (cur.length > 1 ? cur.filter((_, j) => j !== i) : [{ lieu: '', immeuble: '' }]))}>Supprimer</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <datalist id="beton-lieux-imputation">{options.lieux.map((x) => <option key={x} value={x} />)}</datalist>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: '0.5rem' }} onClick={() => setImputations((cur) => [...cur, { lieu: '', immeuble: '' }])}>Ajouter une ligne</button>
          </>
        ) : null}
      </fieldset>

      {essaye && manquants.length > 0 ? <p className="error" role="alert">Champs obligatoires à renseigner : {manquants.join(', ')}.</p> : null}
      {save.error ? <p className="error">{(save.error as Error).message}</p> : null}
      {ajouterReferentiel.error ? <p className="error">{(ajouterReferentiel.error as Error).message}</p> : null}
      <div className="crud-actions" style={{ justifyContent: 'flex-end', marginTop: '0.75rem' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{verrouille ? 'Fermer' : 'Annuler'}</button>
        {!verrouille ? (
          <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending} onClick={enregistrer}>
            {save.isPending ? 'Enregistrement…' : 'Enregistrer le PV'}
          </button>
        ) : null}
      </div>
    </Modal>
  )
}
