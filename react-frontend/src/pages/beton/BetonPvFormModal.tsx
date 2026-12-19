import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { betonApi, clientsApi, sitesApi, type BetonOptions, type BetonPv, type BetonPvPayload, type BetonTypeEssai } from '../../api/client'
import Modal from '../../components/Modal'
import SearchableSelect from '../../components/ds/SearchableSelect'
import { dateEssaiBeton } from '../../lib/betonCalc'
import { formatAppDate } from '../../lib/appLocale'

type AgeRow = { age_valeur: number; age_unite: 'J' | 'H' }

const DEFAULT_AGES: AgeRow[] = [7, 7, 7, 28, 28, 28].map((a) => ({ age_valeur: a, age_unite: 'J' }))
const INFOS_RAPPORT: Array<[string, string]> = [
  ['fournisseur', 'Béton livré par'],
  ['numero_bl', 'N° BL'],
  ['type_echantillon', 'Type d’échantillon'],
  ['methode_serrage', 'Méthode de serrage'],
  ['confectionne_par', 'Confectionnées par'],
  ['conservation_avant_demoulage', 'Conservation avant démoulage'],
  ['conservation_apres_demoulage', 'Conservation après démoulage'],
  ['duree_avant_demoulage', 'Durée avant démoulage'],
  ['duree_apres_demoulage', 'Durée après démoulage'],
  ['plage_temperature', 'Plage de T° après démoulage'],
  ['mode_conservation_labo', 'Mode de conservation au labo'],
  ['preparation_faces', 'Préparation des faces / rectification'],
  ['temperature_essai', 'T° de l’essai'],
]
const today = () => new Date().toISOString().slice(0, 10)
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))

/** Création / modification d'un PV béton : les éprouvettes et leurs dates d'essai se génèrent toutes seules. */
export default function BetonPvFormModal({ pv, options, onClose, onSaved }: {
  pv: BetonPv | null
  options: BetonOptions
  onClose: () => void
  onSaved: () => void
}) {
  const [f, setF] = useState({
    numero_pv: pv?.numero_pv ?? '',
    type_essai: (pv?.type_essai ?? 'compression') as BetonTypeEssai,
    type_prelevement: pv?.type_prelevement ?? '',
    client_id: pv?.client ? String(pv.client.id) : '',
    site_id: pv?.chantier ? String(pv.chantier.id) : '',
    lab_centre_group_id: pv?.centre ? String(pv.centre.id) : '',
    technicien_id: pv?.technicien ? String(pv.technicien.id) : '',
    entreprise: pv?.entreprise ?? '',
    classe_beton: pv?.classe_beton ?? '',
    dimension_nominale: pv?.dimension_nominale ?? '160*320',
    date_prelevement: pv?.date_prelevement ?? today(),
    heure_coulage: pv?.heure_coulage ?? '',
    lieu: pv?.lieu ?? '',
    immeuble: pv?.immeuble ?? '',
    temperature_beton: pv?.temperature_beton != null ? String(pv.temperature_beton) : '',
    temperature_ambiante: pv?.temperature_ambiante != null ? String(pv.temperature_ambiante) : '',
    affaissement: pv?.affaissement != null ? String(pv.affaissement) : '',
    notes: pv?.notes ?? '',
  })
  const [ages, setAges] = useState<AgeRow[]>(
    pv?.eprouvettes?.length ? pv.eprouvettes.map((e) => ({ age_valeur: e.age_valeur, age_unite: e.age_unite })) : DEFAULT_AGES,
  )
  const [infos, setInfos] = useState<Record<string, string>>({ ...options.rapport_infos_defaut, ...(pv?.rapport_infos ?? {}) })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((cur) => ({ ...cur, [k]: v }))

  const { data: clients } = useQuery({ queryKey: ['clients', 'beton'], queryFn: () => clientsApi.list() })
  const { data: sites } = useQuery({
    queryKey: ['sites', 'beton', f.client_id],
    queryFn: () => sitesApi.list({ client_id: Number(f.client_id) }),
    enabled: f.client_id !== '',
  })
  const clientOptions = useMemo(() => {
    const rows = (Array.isArray(clients) ? clients : (clients as { data?: Array<{ id: number; name: string }> } | undefined)?.data) ?? []
    return rows.map((c) => ({ id: String(c.id), label: c.name }))
  }, [clients])

  const setNombre = (n: number) => {
    const count = Math.max(1, Math.min(60, n || 1))
    setAges((cur) => {
      if (count <= cur.length) return cur.slice(0, count)
      const last = cur[cur.length - 1] ?? { age_valeur: 28, age_unite: 'J' as const }
      return [...cur, ...Array.from({ length: count - cur.length }, () => ({ ...last }))]
    })
  }

  const save = useMutation({
    mutationFn: () => {
      const payload: BetonPvPayload = {
        numero_pv: f.numero_pv.trim(),
        type_essai: f.type_essai,
        type_prelevement: f.type_prelevement || null,
        client_id: f.client_id ? Number(f.client_id) : null,
        site_id: f.site_id ? Number(f.site_id) : null,
        lab_centre_group_id: f.lab_centre_group_id ? Number(f.lab_centre_group_id) : null,
        technicien_id: f.technicien_id ? Number(f.technicien_id) : null,
        entreprise: f.entreprise || null,
        classe_beton: f.classe_beton || null,
        dimension_nominale: f.dimension_nominale || null,
        date_prelevement: f.date_prelevement,
        heure_coulage: f.heure_coulage || null,
        lieu: f.lieu || null,
        immeuble: f.immeuble || null,
        temperature_beton: num(f.temperature_beton),
        temperature_ambiante: num(f.temperature_ambiante),
        affaissement: num(f.affaissement),
        notes: f.notes || null,
        rapport_infos: infos,
        eprouvettes: ages,
      }
      return pv ? betonApi.modifierPv(pv.id, payload) : betonApi.creerPv(payload)
    },
    onSuccess: onSaved,
  })

  return (
    <Modal title={pv ? `Modifier le PV ${pv.numero_pv}` : 'Nouveau PV de prélèvement béton'} onClose={onClose} size="xl">
      <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <label className="form-group">
          N° PV *
          <input value={f.numero_pv} maxLength={60} onChange={(e) => set('numero_pv', e.target.value)} placeholder="0556677" />
        </label>
        <label className="form-group">
          Type d’essai *
          <select value={f.type_essai} onChange={(e) => set('type_essai', e.target.value as BetonTypeEssai)}>
            {options.types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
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
          Client
          <SearchableSelect options={clientOptions} value={f.client_id} onChange={(v) => setF((c) => ({ ...c, client_id: v ? String(v) : '', site_id: '' }))} placeholder="Choisir un client" emptyLabel="—" />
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
          <input value={f.entreprise} maxLength={160} onChange={(e) => set('entreprise', e.target.value)} />
        </label>
        <label className="form-group">
          Technicien
          <select value={f.technicien_id} onChange={(e) => set('technicien_id', e.target.value)}>
            <option value="">—</option>
            {options.techniciens.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="form-group">
          Classe de béton
          <input list="beton-classes" value={f.classe_beton} maxLength={40} onChange={(e) => set('classe_beton', e.target.value)} placeholder="B25" />
          <datalist id="beton-classes">{options.classes.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="form-group">
          Dimension nominale
          <input value={f.dimension_nominale} maxLength={40} onChange={(e) => set('dimension_nominale', e.target.value)} placeholder="160*320" />
        </label>
        <label className="form-group">
          Centre
          <select value={f.lab_centre_group_id} onChange={(e) => set('lab_centre_group_id', e.target.value)}>
            <option value="">—</option>
            {options.centres.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
        </label>
        <label className="form-group">
          Type de prélèvement
          <input value={f.type_prelevement} maxLength={60} onChange={(e) => set('type_prelevement', e.target.value)} />
        </label>
        <label className="form-group">
          Lieu de coulage
          <input list="beton-lieux" value={f.lieu} maxLength={255} onChange={(e) => set('lieu', e.target.value)} placeholder="Poteaux RDC" />
          <datalist id="beton-lieux">{options.lieux.map((l) => <option key={l} value={l} />)}</datalist>
        </label>
        <label className="form-group">
          Immeuble
          <input value={f.immeuble} maxLength={160} onChange={(e) => set('immeuble', e.target.value)} />
        </label>
        <label className="form-group">
          Température béton (°C)
          <input inputMode="decimal" value={f.temperature_beton} onChange={(e) => set('temperature_beton', e.target.value)} />
        </label>
        <label className="form-group">
          Température ambiante (°C)
          <input inputMode="decimal" value={f.temperature_ambiante} onChange={(e) => set('temperature_ambiante', e.target.value)} />
        </label>
        <label className="form-group">
          Affaissement (cm)
          <input inputMode="decimal" value={f.affaissement} onChange={(e) => set('affaissement', e.target.value)} />
        </label>
      </div>

      <h3 className="ds-form-section__title" style={{ marginTop: '1rem' }}>Confection et conservation (imprimées sur le rapport)</h3>
      <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        {INFOS_RAPPORT.map(([k, label]) => (
          <label className="form-group" key={k}>
            {label}
            <input value={infos[k] ?? ''} maxLength={160} onChange={(e) => setInfos((cur) => ({ ...cur, [k]: e.target.value }))} />
          </label>
        ))}
      </div>

      <h3 className="ds-form-section__title" style={{ marginTop: '1rem' }}>Éprouvettes</h3>
      <label className="form-group" style={{ maxWidth: '14rem' }}>
        Nombre d’éprouvettes
        <input type="number" min={1} max={60} value={ages.length} onChange={(e) => setNombre(Number(e.target.value))} />
      </label>
      <div className="table-wrap beton-eprouvettes">
        <table className="data-table data-table--compact">
          <thead>
            <tr><th>N° éprouvette</th><th>Âge</th><th>Unité</th><th>Date d’essai</th></tr>
          </thead>
          <tbody>
            {ages.map((a, i) => {
              const date = dateEssaiBeton(f.date_prelevement, a.age_valeur, a.age_unite)
              return (
                <tr key={i}>
                  <td className="data-table__code">{(f.numero_pv.trim() || '…')}/{i + 1}</td>
                  <td>
                    <input
                      type="number" min={0} max={9999} value={a.age_valeur} style={{ width: '6rem' }}
                      aria-label={`Âge de l’éprouvette ${i + 1}`}
                      onChange={(e) => setAges((cur) => cur.map((r, j) => (j === i ? { ...r, age_valeur: Math.max(0, Number(e.target.value) || 0) } : r)))}
                    />
                  </td>
                  <td>
                    <select value={a.age_unite} aria-label={`Unité de l’âge ${i + 1}`} onChange={(e) => setAges((cur) => cur.map((r, j) => (j === i ? { ...r, age_unite: e.target.value as 'J' | 'H' } : r)))}>
                      <option value="J">jours</option>
                      <option value="H">heures</option>
                    </select>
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

      {save.error ? <p className="error">{(save.error as Error).message}</p> : null}
      <div className="crud-actions" style={{ justifyContent: 'flex-end', marginTop: '0.75rem' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Annuler</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending || !f.numero_pv.trim() || !f.date_prelevement} onClick={() => save.mutate()}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer le PV'}
        </button>
      </div>
    </Modal>
  )
}
