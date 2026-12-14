import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rapportBCApi, type RapportBC } from '../../api/client'
import Modal from '../Modal'
import SearchableSelect from '../ds/SearchableSelect'

/**
 * Référencement par l'assistante technique (remarques V8) : elle choisit le chargé d'affaires ;
 * le système génère la référence, la page de garde et le document final (page de garde + rapport).
 */
export default function ReferencerRapportModal({ rapport: initial, onClose }: { rapport: RapportBC; onClose: () => void }) {
  const queryClient = useQueryClient()
  // La liste ne charge pas les versions : on recharge le rapport complet.
  const { data: full } = useQuery({ queryKey: ['rapport-bc', initial.id], queryFn: () => rapportBCApi.get(initial.id) })
  const rapport = full ?? initial
  const [chargeId, setChargeId] = useState<number | ''>(rapport.charge_affaires_id ?? '')
  const [pageGarde, setPageGarde] = useState(rapport.page_garde_type ?? 'laboratoire')
  const [groupe, setGroupe] = useState(rapport.ref_groupe_code ?? '')
  const [result, setResult] = useState<{ reference: string | null; message: string | null } | null>(null)

  const { data: options } = useQuery({ queryKey: ['rapport-bc-signaletique-options'], queryFn: () => rapportBCApi.signaletiqueOptions() })
  const { data: preview } = useQuery({
    queryKey: ['rapport-bc-ref-preview', rapport.id, chargeId, groupe],
    queryFn: () => rapportBCApi.referencePreview({
      rapport_id: rapport.id,
      bon_commande_id: rapport.bon_commande_id,
      ordre_mission_id: rapport.ordre_mission_id,
      jalon_article_id: rapport.jalon_article_id,
      charge_affaires_id: chargeId || null,
      ref_groupe_code: groupe || null,
    }),
    enabled: Boolean(chargeId),
  })

  const referencer = useMutation({
    mutationFn: () => rapportBCApi.referencer(rapport.id, {
      charge_affaires_id: Number(chargeId),
      page_garde_type: pageGarde,
      ref_groupe_code: groupe || null,
    }),
    onSuccess: async (res) => {
      setResult({ reference: res.rapport.reference_rapport ?? null, message: res.message })
      await queryClient.invalidateQueries({ queryKey: ['rapport-bc'] })
      await queryClient.invalidateQueries({ queryKey: ['rapport-bc-list-filtered'] })
      await queryClient.invalidateQueries({ queryKey: ['rapport-bc', rapport.id] })
      await queryClient.invalidateQueries({ queryKey: ['operations'] })
    },
  })

  const finalVersion = rapport.versions?.find((v) => v.kind === 'final')
  const source = rapport.versions?.find((v) => v.kind === 'source')
  const needsGroupe = preview?.missing?.some((m) => /groupe/i.test(m))

  const info: Array<[string, string | null | undefined]> = [
    ['Client', rapport.client?.name],
    ['Chantier', rapport.chantier?.name],
    ['N° PV', rapport.numero_pv],
    ['Réf. labo', rapport.reference_labo],
    ['Jalon', rapport.jalon_label],
    ['Titre', rapport.titre],
  ]

  return (
    <Modal title={`Référencer ${rapport.numero}`} size="wide" onClose={onClose}>
      <dl className="form-grid-2" style={{ marginTop: 0 }}>
        {info.map(([label, value]) => (
          <div key={label} className="form-group">
            <dt className="muted" style={{ fontSize: '0.8rem' }}>{label}</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>{value || '—'}</dd>
          </div>
        ))}
        <div className="form-group">
          <dt className="muted" style={{ fontSize: '0.8rem' }}>Rapport joint</dt>
          <dd style={{ margin: 0 }}>
            {source ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void rapportBCApi.openFile(`/rapport-bc/${rapport.id}/versions/${source.id}/download`, source.original_filename ?? 'rapport.pdf', 'open')}>
                {source.original_filename ?? 'Ouvrir'}
              </button>
            ) : <span className="error">Aucun rapport joint</span>}
          </dd>
        </div>
      </dl>

      {result ? (
        <div className="card" style={{ padding: '0.75rem 1rem', marginTop: '0.75rem' }}>
          <p className="success" style={{ marginTop: 0 }}>Référence générée : <strong>{result.reference}</strong></p>
          {result.message ? <p className="muted">{result.message}</p> : null}
          <div className="crud-actions">
            <button type="button" className="btn btn-primary" onClick={onClose}>Fermer</button>
          </div>
        </div>
      ) : (
        <>
          <div className="form-grid-2" style={{ marginTop: '0.75rem' }}>
            <label className="form-group">Chargé d’affaires *
              <SearchableSelect
                options={(options?.charges_affaires ?? []).map((c) => ({ id: c.id, label: `${c.name} (${c.initiales})` }))}
                value={chargeId === '' ? '' : String(chargeId)}
                onChange={(v) => setChargeId(v ? Number(v) : '')}
                placeholder="Rechercher…"
                emptyLabel="— Choisir —"
              />
            </label>
            <label className="form-group">Page de garde
              <select value={pageGarde} onChange={(e) => setPageGarde(e.target.value)}>
                <option value="in_situ">In situ</option>
                <option value="laboratoire">Laboratoire</option>
              </select>
            </label>
            {needsGroupe || groupe ? (
              <label className="form-group">Code groupe d’articles
                <input type="text" value={groupe} onChange={(e) => setGroupe(e.target.value.toUpperCase())} placeholder="ex. ID" />
              </label>
            ) : null}
            <div className="form-group">
              <span className="muted" style={{ fontSize: '0.8rem' }}>Référence</span>
              <strong>{preview?.reference ?? (chargeId ? '—' : 'Choisir le chargé d’affaires')}</strong>
              {preview?.missing?.length ? <span className="error" style={{ fontSize: '0.8rem' }}>Manque : {preview.missing.join(', ')}</span> : null}
            </div>
          </div>
          {finalVersion ? <p className="muted">Une version finale existe déjà ; elle sera régénérée.</p> : null}
          {referencer.error ? <p className="error">{(referencer.error as Error).message}</p> : null}
          <div className="crud-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Annuler</button>
            <button type="button" className="btn btn-primary" disabled={!chargeId || referencer.isPending} onClick={() => referencer.mutate()}>
              {referencer.isPending ? 'Génération…' : 'Valider et générer'}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
