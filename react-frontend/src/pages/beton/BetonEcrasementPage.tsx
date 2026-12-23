import { useMemo, useState, type KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { betonApi, type BetonEcrasementRow, type BetonMesure, type BetonPvCommentaire, type BetonTypeEssai } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { calculerBeton } from '../../lib/betonCalc'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'
import { imprimerListeEcrasement } from './betonEcrasementPrint'

/** Volets de la liste : la compression antidatée (CPDT) a le sien, séparé des compressions courantes. */
type Volet = BetonTypeEssai | 'cpdt'
const TYPES: Array<{ key: Volet; label: string }> = [
  { key: 'compression', label: 'Compression' },
  { key: 'cpdt', label: 'Compression antidatée (CPDT)' },
  { key: 'fendage', label: 'Traction par fendage' },
  { key: 'flexion', label: 'Traction par flexion' },
  { key: 'convenance', label: 'Convenance' },
]

/** Mesures à saisir selon le type d'essai (cahier des charges). */
const MESURES: Record<BetonTypeEssai, BetonMesure[]> = {
  compression: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'masse', 'charge'],
  convenance: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'masse', 'charge'],
  fendage: ['d1', 'h1', 'charge'],
  flexion: ['d1', 'd2', 'h1', 'charge'],
}
const LABELS: Record<BetonMesure, string> = {
  d1: 'D1', d2: 'D2', d3: 'D3', d4: 'D4', d5: 'D5', d6: 'D6', h1: 'H1', h2: 'H2', h3: 'H3', masse: 'Masse', charge: 'Charge',
}
/** Unité affichée dans l'en-tête : la charge se saisit en kN en compression / convenance, en N en flexion / fendage. */
const uniteDe = (k: BetonMesure, type: BetonTypeEssai) => (k === 'masse' ? 'kg' : k === 'charge' ? (type === 'compression' || type === 'convenance' ? 'kN' : 'N') : 'mm')
type TextField = 'etat_surface' | 'type_rupture' | 'etat_humidite'
type Edit = Partial<Record<BetonMesure, string>> & Partial<Record<TextField, string>>

const today = () => new Date().toISOString().slice(0, 10)
const toNum = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const fmt = (n: number | null, digits = 2) => (n === null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }))

/**
 * Contrôle de béton — fenêtre « Liste d'écrasement » : les éprouvettes dont la date d'essai est arrivée,
 * tous PV confondus. On saisit les mesures, les résultats se calculent, puis on valide en une fois.
 */
export default function BetonEcrasementPage() {
  const qc = useQueryClient()
  const [volet, setVolet] = useState<Volet>('compression')
  const type: BetonTypeEssai = volet === 'cpdt' ? 'compression' : volet
  const antidate = volet === 'cpdt'
  const [du, setDu] = useState(today())
  const [au, setAu] = useState(today())
  const [retards, setRetards] = useState(false)
  const [historique, setHistorique] = useState(false)
  const [edits, setEdits] = useState<Record<number, Edit>>({})
  const [unchecked, setUnchecked] = useState<Set<number>>(new Set())
  const [message, setMessage] = useState('')
  const [commentaires, setCommentaires] = useState<BetonPvCommentaire[]>([])

  const { data, isLoading, error } = useQuery({
    queryKey: ['beton', 'ecrasement', volet, du, au, retards, historique],
    queryFn: () => betonApi.ecrasement({ type_essai: type, antidate, du, au, retards, historique }),
  })
  const rows = useMemo(() => data?.data ?? [], [data])
  const mesures = MESURES[type]
  const complet = type === 'compression' || type === 'convenance'

  const valueOf = (r: BetonEcrasementRow, k: BetonMesure): string => edits[r.id]?.[k] ?? (r[k] === null ? '' : String(r[k]))
  const textOf = (r: BetonEcrasementRow, k: TextField): string => edits[r.id]?.[k] ?? r[k] ?? ''
  const setCell = (id: number, k: BetonMesure | TextField, v: string) => {
    setMessage('')
    setEdits((cur) => ({ ...cur, [id]: { ...cur[id], [k]: v } }))
  }
  const calc = (r: BetonEcrasementRow) => calculerBeton(type, Object.fromEntries(mesures.map((k) => [k, toNum(valueOf(r, k))])))
  const payloadOf = (r: BetonEcrasementRow) => ({
    id: r.id,
    ...Object.fromEntries(mesures.map((k) => [k, toNum(valueOf(r, k))])),
    etat_surface: textOf(r, 'etat_surface') || null,
    type_rupture: textOf(r, 'type_rupture') || null,
    etat_humidite: textOf(r, 'etat_humidite') || null,
  })

  const selected = rows.filter((r) => !unchecked.has(r.id))
  const save = useMutation({
    mutationFn: (valider: boolean) => {
      const cible = valider ? selected : rows.filter((r) => edits[r.id])
      if (cible.length === 0) return Promise.resolve({ enregistrees: 0, validees: 0, commentaires: [] as BetonPvCommentaire[] })
      return betonApi.saisir(cible.map(payloadOf), valider)
    },
    onSuccess: (res, valider) => {
      setEdits({})
      setCommentaires(res.commentaires ?? [])
      setMessage(valider
        ? `${res.validees} éprouvette(s) validée(s) : elles quittent la liste d’écrasement.`
        : `${res.enregistrees} éprouvette(s) enregistrée(s).`)
      qc.invalidateQueries({ queryKey: ['beton'] })
    },
  })

  const imprimer = (vide: boolean) => imprimerListeEcrasement(type, rows.map((r) => ({
    ...r,
    valeurs: Object.fromEntries(mesures.map((k) => [k, valueOf(r, k)])),
    resistance_calculee: fmt(calc(r).resistance),
    rupture: textOf(r, 'type_rupture'),
    surface: textOf(r, 'etat_surface'),
    humidite: textOf(r, 'etat_humidite'),
  })), { du, au }, vide)

  /** Flèches ↑ / ↓ : passer à la même colonne de la ligne précédente ou suivante, sans la souris. */
  const naviguer = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    const { ligne, colonne } = e.currentTarget.dataset
    const cible = document.querySelector<HTMLInputElement>(`input[data-ligne="${Number(ligne) + (e.key === 'ArrowDown' ? 1 : -1)}"][data-colonne="${colonne}"]`)
    if (!cible) return
    e.preventDefault()
    cible.focus()
    cible.select()
  }

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton', to: '/beton/pvs' }, { label: 'Liste d’écrasement' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Liste d’écrasement"
      subtitle="Éprouvettes dont la date d’essai est arrivée, tous PV confondus. Les flèches ↑ et ↓ passent d’une ligne à l’autre dans la même colonne."
      actions={
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={rows.length === 0} onClick={() => imprimer(true)}>Imprimer la liste vide</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={rows.length === 0} onClick={() => imprimer(false)}>Imprimer</button>
          {!historique ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" disabled={save.isPending || Object.keys(edits).length === 0} onClick={() => save.mutate(false)}>Enregistrer</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending || selected.length === 0} onClick={() => save.mutate(true)}>
                Valider ({selected.length})
              </button>
            </>
          ) : null}
        </div>
      }
    >
      <BetonTabs />
      <div className="mission-task-list__filters" role="group" aria-label="Type d’essai">
        {TYPES.map((t) => (
          <button key={t.key} type="button" aria-pressed={volet === t.key} className={`beton-type${volet === t.key ? ' beton-type--active' : ''}`} onClick={() => { setVolet(t.key); setEdits({}); setUnchecked(new Set()) }}>
            {t.label}
          </button>
        ))}
      </div>
      <section className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
        <div className="form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', alignItems: 'end' }}>
          <label className="form-group">Date d’essai du<input type="date" value={du} onChange={(e) => { setDu(e.target.value); if (e.target.value > au) setAu(e.target.value) }} /></label>
          <label className="form-group">au<input type="date" value={au} min={du} onChange={(e) => setAu(e.target.value)} /></label>
          <label className="pdf-layout-editor__check">
            <input type="checkbox" checked={retards} disabled={historique} onChange={(e) => setRetards(e.target.checked)} /> Inclure les retards
          </label>
          <label className="pdf-layout-editor__check">
            <input type="checkbox" checked={historique} onChange={(e) => { setHistorique(e.target.checked); setEdits({}) }} /> Historique (déjà validées)
          </label>
        </div>
      </section>

      {message ? <p className="beton-message" role="status">{message}</p> : null}
      {commentaires.length > 0 ? (
        <section className="card no-print" style={{ padding: '0.75rem 1rem', marginBottom: '0.75rem' }}>
          <h3 className="ds-form-section__title">Commentaires générés</h3>
          <ul className="beton-commentaires">
            {commentaires.map((c) => (
              <li key={c.id}>
                <strong>PV {c.numero_pv} — {c.age_label}</strong>
                {c.resistance_moyenne != null ? <span className="muted"> — moyenne {c.resistance_moyenne} MPa</span> : null}
                <p>{c.texte ?? 'Aucun commentaire paramétré pour ces critères : à compléter dans « Commentaires et lieux ».'}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {save.error ? <p className="error">{(save.error as Error).message}</p> : null}
      {isLoading ? <p className="muted">Chargement…</p> : (
        <section className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact beton-grid">
              <thead>
                <tr>
                  {!historique ? <th aria-label="Sélection" /> : null}
                  <th>N° PV</th><th>Dim.</th><th>N° éprouvette</th><th>Âge</th><th>Classe</th><th>Technicien</th><th>Date essai</th>
                  {mesures.map((k) => <th key={k} className="data-table__num">{LABELS[k]} ({uniteDe(k, type)})</th>)}
                  {complet ? <><th className="data-table__num">Moy. Ø (mm)</th><th className="data-table__num">Moy. H (mm)</th><th className="data-table__num">Masse vol. (kg/m³)</th></> : null}
                  <th className="data-table__num">{complet ? 'Résistance (MPa)' : 'fct (MPa)'}</th>
                  {complet ? <th>État surface</th> : null}
                  {type === 'flexion' ? <th>Humidité surface</th> : null}
                  <th>Type rupture</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={30} className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>
                    {historique ? 'Aucune éprouvette validée sur cette période.' : 'Aucune éprouvette à écraser pour ces dates.'}
                  </td></tr>
                ) : rows.map((r, i) => {
                  const c = calc(r)
                  return (
                    <tr key={r.id}>
                      {!historique ? (
                        <td>
                          <input
                            type="checkbox" checked={!unchecked.has(r.id)} aria-label={`Sélectionner ${r.numero}`}
                            onChange={() => setUnchecked((cur) => { const n = new Set(cur); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n })}
                          />
                        </td>
                      ) : null}
                      <td><span className="code-badge">{r.numero_pv}</span></td>
                      <td>{r.dimension_nominale ?? '—'}</td>
                      <td>{r.numero}</td>
                      <td>{r.age_label}</td>
                      <td>{r.classe_beton_rapport ?? r.classe_beton ?? '—'}</td>
                      <td>{r.technicien ?? '—'}</td>
                      <td>{formatAppDate(r.date_essai)}</td>
                      {mesures.map((k) => (
                        <td key={k} className="data-table__num">
                          {historique ? fmt(toNum(valueOf(r, k))) : (
                            <input className="beton-grid__input" inputMode="decimal" value={valueOf(r, k)} aria-label={`${LABELS[k]} (${uniteDe(k, type)}) — ${r.numero}`} data-ligne={i} data-colonne={k} onKeyDown={naviguer} onChange={(e) => setCell(r.id, k, e.target.value)} />
                          )}
                        </td>
                      ))}
                      {complet ? (
                        <>
                          <td className="data-table__num beton-grid__calc">{fmt(c.moyen_diametre)}</td>
                          <td className="data-table__num beton-grid__calc">{fmt(c.moyen_hauteur)}</td>
                          <td className="data-table__num beton-grid__calc">{c.masse_volumique ?? '—'}</td>
                        </>
                      ) : null}
                      <td className="data-table__num beton-grid__calc beton-grid__calc--main">{fmt(c.resistance)}</td>
                      {complet ? <td>{historique ? textOf(r, 'etat_surface') : <input className="beton-grid__text" value={textOf(r, 'etat_surface')} aria-label={`État de surface — ${r.numero}`} data-ligne={i} data-colonne="etat_surface" onKeyDown={naviguer} onChange={(e) => setCell(r.id, 'etat_surface', e.target.value)} />}</td> : null}
                      {type === 'flexion' ? <td>{historique ? textOf(r, 'etat_humidite') : <input className="beton-grid__text" value={textOf(r, 'etat_humidite')} aria-label={`Humidité de surface — ${r.numero}`} data-ligne={i} data-colonne="etat_humidite" onKeyDown={naviguer} onChange={(e) => setCell(r.id, 'etat_humidite', e.target.value)} />}</td> : null}
                      <td>{historique ? textOf(r, 'type_rupture') : <input className="beton-grid__text" value={textOf(r, 'type_rupture')} aria-label={`Type de rupture — ${r.numero}`} data-ligne={i} data-colonne="type_rupture" onKeyDown={naviguer} onChange={(e) => setCell(r.id, 'type_rupture', e.target.value)} />}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </ModuleEntityShell>
  )
}
