import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { catalogueApi, type RefArticleRow } from '../../api/client'

/** Groupes connus (fichier client « Article_Groupe ») — saisie libre possible. */
export const ARTICLE_GROUPS: { code: string; label: string }[] = [
  { code: 'ID', label: 'Identification' },
  { code: 'PR', label: 'Proctor' },
  { code: 'CB', label: 'Contrôle de béton' },
  { code: 'CC', label: 'Contrôle de compactage' },
  { code: 'EE', label: 'Mélange et liants hydrocarbonés' },
  { code: 'PM', label: 'Produits manufacturés' },
  { code: 'AES', label: 'Essai in situ' },
  { code: 'ESPL', label: 'Essais speciaux labo' },
  { code: 'ESPS', label: 'Essais speciaux in situ' },
  { code: 'ESP', label: 'Essais speciaux' },
  { code: 'EF', label: 'Etude de formulation' },
]

/**
 * Groupe d'articles (remarque V6 n° 2) : chaque groupe a sa propre numérotation Réf. labo,
 * remise à zéro chaque année (ex. 0001/ID/2026).
 */
export default function ArticleGroupPanel({ article, canEdit, onSaved }: {
  article: RefArticleRow
  canEdit: boolean
  onSaved: () => void
}) {
  const [code, setCode] = useState(article.groupe_code ?? '')
  const [label, setLabel] = useState(article.groupe_libelle ?? '')
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    setCode(article.groupe_code ?? '')
    setLabel(article.groupe_libelle ?? '')
  }, [article.groupe_code, article.groupe_libelle])

  const save = useMutation({
    mutationFn: () => catalogueApi.updateArticle(article.id, {
      groupe_code: code.trim().toUpperCase() || null,
      groupe_libelle: label.trim() || null,
    }),
    onSuccess: () => {
      setMessage('Groupe enregistré.')
      onSaved()
    },
    onError: (error) => setMessage((error as Error).message),
  })

  const year = new Date().getFullYear()
  const dirty = (code.trim().toUpperCase() || null) !== (article.groupe_code ?? null)
    || (label.trim() || null) !== (article.groupe_libelle ?? null)

  return (
    <section className="card" style={{ marginTop: '1rem' }}>
      <h2 className="card__title">Groupe d’articles (Réf. labo)</h2>
      {canEdit ? (
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ display: 'grid', gap: '0.25rem' }}>
            Groupe
            <select
              value={ARTICLE_GROUPS.some((g) => g.code === code) ? code : (code ? '__autre' : '')}
              onChange={(e) => {
                const next = e.target.value
                if (next === '__autre') { setCode(''); return }
                setCode(next)
                setLabel(ARTICLE_GROUPS.find((g) => g.code === next)?.label ?? '')
              }}
            >
              <option value="">— Aucun groupe —</option>
              {ARTICLE_GROUPS.map((g) => <option key={g.code} value={g.code}>{g.code} — {g.label}</option>)}
              <option value="__autre">Autre code…</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: '0.25rem' }}>
            Code
            <input value={code} maxLength={16} onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())} style={{ width: '7rem' }} />
          </label>
          <label style={{ display: 'grid', gap: '0.25rem', flex: '1 1 14rem' }}>
            Libellé du groupe
            <input value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <button type="button" className="btn btn-primary btn-sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            Enregistrer
          </button>
        </div>
      ) : (
        <p style={{ margin: 0 }}>{article.groupe_code ? `${article.groupe_code} — ${article.groupe_libelle ?? ''}` : 'Aucun groupe'}</p>
      )}
      <p className="text-muted" style={{ margin: '0.6rem 0 0', fontSize: '0.85rem' }}>
        {code
          ? `${article.kind === 'jalon' ? 'Chaque jalon' : 'Chaque jalon sans groupe contenant cet article'} reçoit à sa réception une Réf. labo du groupe ${code.toUpperCase()} (ex. ${String(1).padStart(4, '0')}/${code.toUpperCase()}/${year}), reprise par toutes ses tâches labo. Compteur propre au groupe, remis à zéro chaque année.`
          : article.kind === 'jalon'
            ? 'Sans groupe, ce jalon ne reçoit pas de Réf. labo.'
            : 'Le groupe du jalon est utilisé en priorité ; celui de l’article ne sert qu’à défaut.'}
      </p>
      {message ? <p className="text-muted" style={{ margin: '0.4rem 0 0' }}>{message}</p> : null}
    </section>
  )
}
