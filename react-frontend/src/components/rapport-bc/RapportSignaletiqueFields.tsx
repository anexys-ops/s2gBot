import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { rapportBCApi, type RapportBCOrdreMissionOption } from '../../api/client'

/** Valeurs de la signalétique d'un rapport de mission (fenêtre de création et fiche). */
export type RapportSignaletiqueValue = {
  ordre_mission_id: number | null
  jalon_article_id: number | null
  numero_pv: string
  reference_labo: string
  charge_affaires_id: number | null
  page_garde_type: string
  ref_groupe_code: string
  titre: string
  reference_rapport: string
}

export const EMPTY_SIGNALETIQUE: RapportSignaletiqueValue = {
  ordre_mission_id: null,
  jalon_article_id: null,
  numero_pv: '',
  reference_labo: '',
  charge_affaires_id: null,
  page_garde_type: '',
  ref_groupe_code: '',
  titre: '',
  reference_rapport: '',
}

const OM_TYPE_LABELS: Record<string, string> = { technicien: 'Terrain', labo: 'Laboratoire', ingenieur: 'Ingénierie' }

function omLabel(om: RapportBCOrdreMissionOption) {
  const parts = [om.numero, OM_TYPE_LABELS[om.type] ?? om.type]
  if (om.bon_commande) parts.push(om.bon_commande.numero)
  if (om.client) parts.push(om.client.name)
  return parts.join(' · ')
}

type Props = {
  value: RapportSignaletiqueValue
  onChange: (next: RapportSignaletiqueValue) => void
  /** BC imposé (fiche d'un rapport existant) : seuls ses ordres de mission sont proposés. */
  bonCommandeId?: number | null
  /** Appelé quand l'ordre de mission choisi porte un autre BC (fenêtre de création). */
  onBonCommandeFromOm?: (bcId: number) => void
  /** Rapport existant : garde son numéro dans l'aperçu et permet de corriger la référence. */
  rapportId?: number
  /** Client / chantier connus quand aucun ordre de mission n'est choisi. */
  fallbackClient?: string | null
  fallbackChantier?: string | null
}

export default function RapportSignaletiqueFields({
  value,
  onChange,
  bonCommandeId,
  onBonCommandeFromOm,
  rapportId,
  fallbackClient,
  fallbackChantier,
}: Props) {
  const set = <K extends keyof RapportSignaletiqueValue>(key: K, v: RapportSignaletiqueValue[K]) => onChange({ ...value, [key]: v })
  const [omSearch, setOmSearch] = useState('')
  const [editRef, setEditRef] = useState(false)

  const { data: options } = useQuery({
    queryKey: ['rapport-bc-signaletique-options'],
    queryFn: () => rapportBCApi.signaletiqueOptions(),
    staleTime: 60_000,
  })

  const selectedOm = options?.ordres_mission.find((o) => o.id === value.ordre_mission_id) ?? null
  const effectiveBcId = bonCommandeId ?? selectedOm?.bon_commande?.id ?? null

  const omChoices = useMemo(() => {
    let list = options?.ordres_mission ?? []
    if (bonCommandeId) list = list.filter((o) => o.bon_commande?.id === bonCommandeId)
    const s = omSearch.trim().toLowerCase()
    if (s) list = list.filter((o) => omLabel(o).toLowerCase().includes(s) || (o.chantier?.name ?? '').toLowerCase().includes(s))
    if (selectedOm && !list.some((o) => o.id === selectedOm.id)) list = [selectedOm, ...list]
    return list
  }, [options, bonCommandeId, omSearch, selectedOm])

  const { data: jalons = [] } = useQuery({
    queryKey: ['rapport-bc-jalons', value.ordre_mission_id, effectiveBcId],
    queryFn: () => rapportBCApi.jalons({ ordre_mission_id: value.ordre_mission_id, bon_commande_id: effectiveBcId }),
    staleTime: 60_000,
  })
  const suggestedJalons = jalons.filter((j) => j.suggested)
  const otherJalons = jalons.filter((j) => !j.suggested)
  const selectedJalon = jalons.find((j) => j.id === value.jalon_article_id) ?? null
  const jalonWithoutGroup = !!selectedJalon && !selectedJalon.groupe_code

  const previewParams = {
    rapport_id: rapportId ?? null,
    bon_commande_id: effectiveBcId,
    ordre_mission_id: value.ordre_mission_id,
    jalon_article_id: value.jalon_article_id,
    charge_affaires_id: value.charge_affaires_id,
    ref_groupe_code: jalonWithoutGroup ? value.ref_groupe_code : null,
  }
  const { data: preview } = useQuery({
    queryKey: ['rapport-bc-reference-preview', previewParams],
    queryFn: () => rapportBCApi.referencePreview(previewParams),
    staleTime: 10_000,
  })

  const clientName = selectedOm?.client?.name ?? fallbackClient ?? null
  const chantierName = selectedOm?.chantier?.name ?? fallbackChantier ?? null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <label className="form-group">
        Ordre de mission
        <input
          type="search"
          placeholder="Rechercher un OM (numéro, BC, client, chantier)…"
          value={omSearch}
          onChange={(e) => setOmSearch(e.target.value)}
          style={{ marginBottom: 6 }}
        />
        <select
          value={value.ordre_mission_id ?? ''}
          onChange={(e) => {
            const id = e.target.value ? Number(e.target.value) : null
            onChange({ ...value, ordre_mission_id: id, jalon_article_id: id === value.ordre_mission_id ? value.jalon_article_id : null })
            const om = options?.ordres_mission.find((o) => o.id === id)
            if (om?.bon_commande && onBonCommandeFromOm) onBonCommandeFromOm(om.bon_commande.id)
          }}
        >
          <option value="">— Aucun ordre de mission —</option>
          {omChoices.map((om) => (
            <option key={om.id} value={om.id}>{omLabel(om)}</option>
          ))}
        </select>
        <span className="text-muted" style={{ fontSize: '0.75rem' }}>
          Les tâches de l'ordre de mission sont associées au rapport à sa création.
        </span>
      </label>

      <div className="form-grid-2">
        <label className="form-group">
          Jalon
          <select value={value.jalon_article_id ?? ''} onChange={(e) => set('jalon_article_id', e.target.value ? Number(e.target.value) : null)}>
            <option value="">— Choisir un jalon —</option>
            {suggestedJalons.length > 0 && (
              <optgroup label="Jalons de ce bon de commande">
                {suggestedJalons.map((j) => (
                  <option key={j.id} value={j.id}>{j.libelle}{j.groupe_code ? ` (${j.groupe_code})` : ''}</option>
                ))}
              </optgroup>
            )}
            <optgroup label={suggestedJalons.length > 0 ? 'Autres jalons' : 'Jalons'}>
              {otherJalons.map((j) => (
                <option key={j.id} value={j.id}>{j.libelle}{j.groupe_code ? ` (${j.groupe_code})` : ''}</option>
              ))}
            </optgroup>
          </select>
        </label>
        {jalonWithoutGroup ? (
          <label className="form-group">
            Code groupe d'articles
            <input
              type="text"
              placeholder="ex. ID"
              value={value.ref_groupe_code}
              maxLength={20}
              onChange={(e) => set('ref_groupe_code', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
          </label>
        ) : (
          <label className="form-group">
            Groupe d'articles
            <input type="text" readOnly value={selectedJalon ? `${selectedJalon.groupe_code ?? ''} — ${selectedJalon.groupe_libelle ?? ''}` : ''} placeholder="Selon le jalon" />
          </label>
        )}
        <label className="form-group">
          Client
          <input type="text" readOnly value={clientName ?? ''} placeholder="Selon l'ordre de mission" />
        </label>
        <label className="form-group">
          Chantier
          <input type="text" readOnly value={chantierName ?? ''} placeholder="Selon l'ordre de mission" />
        </label>
        <label className="form-group">
          Numéro PV
          <input type="text" maxLength={80} value={value.numero_pv} onChange={(e) => set('numero_pv', e.target.value)} />
        </label>
        <label className="form-group">
          Référence laboratoire
          <input type="text" maxLength={80} placeholder="ex. 469-1/ID/2026" value={value.reference_labo} onChange={(e) => set('reference_labo', e.target.value)} />
        </label>
        <label className="form-group">
          Chargé d'affaires
          <select value={value.charge_affaires_id ?? ''} onChange={(e) => set('charge_affaires_id', e.target.value ? Number(e.target.value) : null)}>
            <option value="">— Choisir —</option>
            {(options?.charges_affaires ?? []).map((u) => (
              <option key={u.id} value={u.id}>{u.name}{u.initiales ? ` (${u.initiales})` : ''}</option>
            ))}
          </select>
        </label>
        <label className="form-group">
          Type de page de garde
          <select value={value.page_garde_type} onChange={(e) => set('page_garde_type', e.target.value)}>
            <option value="">— Choisir —</option>
            {(options?.page_garde_types ?? []).map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="form-group">
        Titre du rapport
        <input type="text" maxLength={255} placeholder="ex. Essai d'identification des granulats pour lit de pose" value={value.titre} onChange={(e) => set('titre', e.target.value)} />
      </label>

      <div className="form-group">
        Référence rapport
        {editRef ? (
          <input
            type="text"
            maxLength={80}
            placeholder="ex. MO-FH/61ID/26"
            value={value.reference_rapport}
            onChange={(e) => set('reference_rapport', e.target.value.toUpperCase())}
          />
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: '0.95rem' }}>
              {preview?.reference ?? (value.reference_rapport || '—')}
            </strong>
            {rapportId ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { set('reference_rapport', preview?.reference ?? value.reference_rapport); setEditRef(true) }}>
                Corriger
              </button>
            ) : null}
          </div>
        )}
        <span className="text-muted" style={{ fontSize: '0.75rem' }}>
          {preview?.reference
            ? 'Format centre-chargé/numéro+groupe/année, générée automatiquement à l’enregistrement.'
            : preview?.missing?.length
              ? `Pour la générer, il manque : ${preview.missing.join(', ')}.`
              : 'Générée automatiquement à l’enregistrement.'}
        </span>
      </div>
    </div>
  )
}

/** Corps de requête à partir des valeurs du formulaire. */
export function signaletiquePayload(v: RapportSignaletiqueValue, opts: { includeReference?: boolean } = {}) {
  return {
    titre: v.titre.trim() || undefined,
    ordre_mission_id: v.ordre_mission_id,
    jalon_article_id: v.jalon_article_id,
    numero_pv: v.numero_pv.trim() || null,
    reference_labo: v.reference_labo.trim() || null,
    charge_affaires_id: v.charge_affaires_id,
    page_garde_type: v.page_garde_type || null,
    ref_groupe_code: v.ref_groupe_code.trim() || null,
    ...(opts.includeReference && v.reference_rapport.trim() ? { reference_rapport: v.reference_rapport.trim() } : {}),
  }
}
