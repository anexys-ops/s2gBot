import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { circuitsApi, type CircuitModule, type CircuitStatut } from '../../api/client'

type Choix = { id: number; name: string }

/** Liste à cocher repliable : affiche le nombre d'éléments choisis, ou le libellé « vide ». */
function Selection({ titre, vide, choix, valeurs, onChange, disabled }: {
  titre: string; vide: string; choix: Choix[]; valeurs: number[]; onChange: (v: number[]) => void; disabled: boolean
}) {
  const noms = choix.filter((c) => valeurs.includes(c.id)).map((c) => c.name)
  return (
    <details className="circuit-selection">
      <summary><span>{titre}</span><strong>{noms.length ? noms.join(', ') : vide}</strong></summary>
      <div className="circuit-selection__liste">
        {choix.length === 0 ? <span className="muted">Aucun élément disponible.</span> : choix.map((c) => (
          <label key={c.id} className="pdf-layout-editor__check">
            <input type="checkbox" checked={valeurs.includes(c.id)} disabled={disabled}
              onChange={() => onChange(valeurs.includes(c.id) ? valeurs.filter((x) => x !== c.id) : [...valeurs, c.id])} /> {c.name}
          </label>
        ))}
      </div>
    </details>
  )
}

const NOUVEAU: CircuitStatut = { code: '', libelle: '', modification: true, modification_pv: true, impression: false, final: false, groupes_consultation: [], groupes_traitement: [], utilisateurs_traitement: [], transitions: [] }

/**
 * Paramétrage d'un circuit de validation : statuts créés librement, droit de modification et d'impression par statut,
 * groupes autorisés à consulter et à traiter chaque statut, transitions possibles et groupes qui peuvent les faire.
 */
export default function CircuitEditor({ module }: { module: CircuitModule }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['circuit', module], queryFn: () => circuitsApi.get(module) })
  const [edition, setEdition] = useState<CircuitStatut[] | null>(null)
  const statuts = edition ?? data?.statuts ?? []
  const peutModifier = data?.peut_modifier ?? false
  // Béton et compactage partagent le même principe (onglets À traiter / En cours / Clôturés, responsables par défaut).
  const beton = module !== 'rapport_bc'
  const save = useMutation({
    mutationFn: () => circuitsApi.save(module, statuts),
    onSuccess: (res) => {
      setEdition(null)
      qc.setQueryData(['circuit', module], res)
      qc.invalidateQueries({ queryKey: ['beton'] })
      qc.invalidateQueries({ queryKey: ['rapport-bc-statuts'] })
    },
  })
  const maj = (i: number, patch: Partial<CircuitStatut>) => setEdition(statuts.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const deplacer = (i: number, sens: -1 | 1) => {
    const next = [...statuts]
    const [s] = next.splice(i, 1)
    next.splice(i + sens, 0, s)
    setEdition(next)
  }
  const codes = statuts.map((s) => s.code.trim())
  const doublon = codes.some((c, i) => c !== '' && codes.indexOf(c) !== i)
  const incomplet = codes.some((c) => c === '')

  if (isLoading) return <p className="muted">Chargement…</p>
  if (error || !data) return <p className="error">{(error as Error | null)?.message ?? 'Circuit indisponible.'}</p>
  return (
    <div className="circuit-editor">
      <p className="muted" style={{ marginTop: 0 }}>
        Créez les statuts du circuit dans l’ordre, puis réglez pour chacun : le droit de modification et d’impression, les groupes qui le consultent,
        ceux qui le traitent, et les statuts vers lesquels le document peut passer. Les personnes qui traitent un statut peuvent toujours en faire les transitions ;
        il n’est pas nécessaire de les répéter sur chaque transition. {beton ? 'Chaque utilisateur retrouve dans l’onglet « À traiter » les rapports aux statuts qu’il traite, dans « En cours » les autres (en consultation), et dans « Clôturés » ceux arrivés à un statut final.' : ''} Les droits d’un statut s’appliquent à tous les utilisateurs concernés,
        quels que soient les droits de leur groupe. {beton
          ? 'Sans groupe ni personne désignés pour traiter un statut, les responsables le traitent.'
          : 'Sans groupe désigné, tous les utilisateurs habilités aux rapports traitent le statut ; sans transition définie, tous les changements de statut restent possibles.'}
        {' '}Dès qu’un groupe ou une personne est désigné pour traiter un statut, eux seuls le traitent : un administrateur qui n’en fait pas partie le voit en consultation.
      </p>
      {!data.parametre ? <p className="beton-message" role="status">Ce circuit n’a pas encore été paramétré : les statuts ci-dessous sont ceux par défaut.</p> : null}
      {save.error ? <p className="error" role="alert">{(save.error as Error).message}</p> : null}
      {doublon ? <p className="error" role="alert">Deux statuts portent le même code.</p> : null}

      {statuts.map((s, i) => (
        <section className="card circuit-statut" key={i}>
          <div className="circuit-statut__entete">
            <label className="form-group">
              Code
              <input value={s.code} maxLength={20} disabled={!peutModifier} placeholder="10" onChange={(e) => maj(i, { code: e.target.value.replace(/[^A-Za-z0-9_-]/g, '') })} />
            </label>
            <label className="form-group circuit-statut__libelle">
              Libellé
              <input value={s.libelle} maxLength={80} disabled={!peutModifier} placeholder="Validation responsable contrôle" onChange={(e) => maj(i, { libelle: e.target.value })} />
            </label>
            {peutModifier ? (
              <div className="crud-actions">
                <button type="button" className="btn btn-secondary btn-sm" disabled={i === 0} onClick={() => deplacer(i, -1)} aria-label={`Monter le statut ${s.code}`}>↑</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={i === statuts.length - 1} onClick={() => deplacer(i, 1)} aria-label={`Descendre le statut ${s.code}`}>↓</button>
                <button type="button" className="btn btn-danger-outline btn-sm" disabled={statuts.length <= 1}
                  onClick={() => setEdition(statuts.filter((_, j) => j !== i).map((x) => ({ ...x, transitions: x.transitions.filter((t) => t.vers !== s.code) })))}>Supprimer</button>
              </div>
            ) : null}
          </div>

          <div className="circuit-statut__droits">
            <label className="pdf-layout-editor__check">
              <input type="checkbox" checked={s.modification} disabled={!peutModifier} onChange={(e) => maj(i, { modification: e.target.checked, modification_pv: e.target.checked ? s.modification_pv : false })} />
              Droit de modification : {s.modification ? 'autorisé' : 'non autorisé'}
            </label>
            {module === 'beton' ? (
              <label className="pdf-layout-editor__check">
                <input type="checkbox" checked={s.modification && s.modification_pv} disabled={!peutModifier || !s.modification} onChange={(e) => maj(i, { modification_pv: e.target.checked })} />
                Modification du PV : {s.modification && s.modification_pv ? 'autorisée' : 'non autorisée'}
              </label>
            ) : null}
            <label className="pdf-layout-editor__check">
              <input type="checkbox" checked={s.impression} disabled={!peutModifier} onChange={(e) => maj(i, { impression: e.target.checked })} />
              Droit d’impression : {s.impression ? 'autorisé' : 'non autorisé'}
            </label>
            <label className="pdf-layout-editor__check" title="Un document arrivé à un statut final est rangé dans l’onglet « Clôturés ».">
              <input type="checkbox" checked={s.final} disabled={!peutModifier} onChange={(e) => maj(i, { final: e.target.checked })} />
              Statut final (clôture) : {s.final ? 'oui' : 'non'}
            </label>
          </div>

          <div className="circuit-statut__groupes">
            {!beton ? <Selection titre="Groupes qui consultent" vide="Tous les utilisateurs" choix={data.groupes} valeurs={s.groupes_consultation} disabled={!peutModifier} onChange={(v) => maj(i, { groupes_consultation: v })} /> : null}
            <Selection titre="Groupes qui traitent" vide={beton ? 'Les responsables' : 'Tous les utilisateurs habilités'} choix={data.groupes} valeurs={s.groupes_traitement} disabled={!peutModifier} onChange={(v) => maj(i, { groupes_traitement: v })} />
            <Selection titre="Personnes désignées en plus" vide="Aucune" choix={data.utilisateurs} valeurs={s.utilisateurs_traitement} disabled={!peutModifier} onChange={(v) => maj(i, { utilisateurs_traitement: v })} />
          </div>

          <div className="circuit-statut__transitions">
            <strong>Transitions depuis ce statut</strong>
            {s.transitions.length === 0 ? <span className="muted"> — {beton ? 'aucune : le document reste à ce statut.' : 'non définies : tous les statuts sont possibles.'}</span> : null}
            {s.transitions.map((t, k) => (
              <div className="circuit-transition" key={k}>
                <label className="form-group">
                  Vers le statut
                  <select value={t.vers} disabled={!peutModifier} onChange={(e) => maj(i, { transitions: s.transitions.map((x, m) => (m === k ? { ...x, vers: e.target.value } : x)) })}>
                    <option value="">—</option>
                    {statuts.filter((x) => x.code && x.code !== s.code).map((x) => <option key={x.code} value={x.code}>{x.code} — {x.libelle || x.code}</option>)}
                  </select>
                </label>
                <Selection titre="Autres groupes autorisés à faire cette transition" vide="Aucun en plus de ceux qui traitent le statut" choix={data.groupes} valeurs={t.groupes} disabled={!peutModifier}
                  onChange={(v) => maj(i, { transitions: s.transitions.map((x, m) => (m === k ? { ...x, groupes: v } : x)) })} />
                {peutModifier ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => maj(i, { transitions: s.transitions.filter((_, m) => m !== k) })}>Retirer</button> : null}
              </div>
            ))}
            {peutModifier ? (
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: '0.4rem' }} disabled={statuts.length < 2}
                onClick={() => maj(i, { transitions: [...s.transitions, { vers: '', groupes: [] }] })}>Ajouter une transition</button>
            ) : null}
          </div>
        </section>
      ))}

      {peutModifier ? (
        <div className="crud-actions" style={{ marginTop: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdition([...statuts, { ...NOUVEAU }])}>Ajouter un statut</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!edition || save.isPending || doublon || incomplet}
            onClick={() => save.mutate()}>{save.isPending ? 'Enregistrement…' : 'Enregistrer le circuit'}</button>
          {edition ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setEdition(null); save.reset() }}>Annuler les changements</button> : null}
          {incomplet ? <span className="muted">Donnez un code à chaque statut.</span> : null}
        </div>
      ) : <p className="muted">Le paramétrage du circuit est réservé à l’administration du laboratoire et aux responsables.</p>}
    </div>
  )
}
