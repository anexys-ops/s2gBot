import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  catalogueApi,
  labReportsApi,
  samplesReceptionApi,
  type LabReport,
  type LabReportSection,
} from '../../../api/client'
import { useAuth } from '../../../contexts/AuthContext'
import { canManageValidation } from '../../../lib/rolePermissions'
import { useDebouncedValue } from '../../../hooks/useDebouncedValue'

type Status = LabReport['status']

/** Étapes du rapport d'essais et droits (alignés sur LabReport::TRANSITIONS et LabReportController::transition). */
const STEPS: Array<{ status: Status; label: string }> = [
  { status: 'brouillon', label: 'Brouillon' },
  { status: 'en_validation', label: 'En validation' },
  { status: 'valide', label: 'Validé' },
  { status: 'signe', label: 'Signé' },
  { status: 'emis', label: 'Émis' },
]

const NEXT_ACTIONS: Record<Status, Array<{ to: Status; label: string; managerOnly: boolean; primary?: boolean }>> = {
  brouillon: [{ to: 'en_validation', label: 'Soumettre à validation', managerOnly: false, primary: true }],
  en_validation: [
    { to: 'valide', label: 'Valider le rapport', managerOnly: true, primary: true },
    { to: 'brouillon', label: 'Renvoyer en brouillon', managerOnly: true },
  ],
  valide: [{ to: 'signe', label: 'Signer', managerOnly: true, primary: true }],
  signe: [{ to: 'emis', label: 'Émettre au client', managerOnly: true, primary: true }],
  emis: [],
}

export const isLabReportEditable = (status: Status) => status === 'brouillon' || status === 'en_validation'

export default function LabReportWorkflow({ report }: { report: LabReport }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { user } = useAuth()
  const isManager = canManageValidation(user)
  const editable = isLabReportEditable(report.status)
  const [error, setError] = useState<string | null>(null)
  const refresh = () => {
    setError(null)
    void qc.invalidateQueries({ queryKey: ['lab-report', report.id] })
    void qc.invalidateQueries({ queryKey: ['lab-reports'] })
  }
  const onError = (e: unknown) => setError((e as Error).message)

  const transition = useMutation({
    mutationFn: (to: Status) => labReportsApi.transition(report.id, to),
    onSuccess: refresh,
    onError,
  })
  const remove = useMutation({
    mutationFn: () => labReportsApi.delete(report.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lab-reports'] })
      navigate('/labo/rapports')
    },
    onError,
  })

  const currentIndex = STEPS.findIndex((s) => s.status === report.status)
  const actions = NEXT_ACTIONS[report.status].filter((a) => isManager || !a.managerOnly)

  return (
    <div className="card no-print lab-report-workflow" style={{ marginBottom: '1rem' }}>
      <ol className="lab-report-workflow__steps" aria-label="Étapes du rapport">
        {STEPS.map((step, i) => (
          <li
            key={step.status}
            className={`lab-report-workflow__step${i < currentIndex ? ' is-done' : ''}${i === currentIndex ? ' is-current' : ''}`}
          >
            {step.label}
          </li>
        ))}
      </ol>
      <div className="lab-report-workflow__actions">
        {actions.map((a) => (
          <button
            key={a.to}
            type="button"
            className={`btn btn-sm ${a.primary ? 'btn-primary' : 'btn-secondary'}`}
            disabled={transition.isPending}
            onClick={() => transition.mutate(a.to)}
          >
            {a.label}
          </button>
        ))}
        {report.status === 'en_validation' && !isManager ? (
          <span className="text-muted">En attente de validation par le responsable.</span>
        ) : null}
        {report.status === 'brouillon' ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm btn-danger-outline"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Supprimer le rapport ${report.number} ?`)) remove.mutate()
            }}
          >
            Supprimer le brouillon
          </button>
        ) : null}
        {!editable ? <span className="text-muted">Rapport validé : il n’est plus modifiable.</span> : null}
      </div>
      {error ? <p className="error">{error}</p> : null}
      {editable ? (
        <>
          <ReportHeaderForm report={report} onSaved={refresh} onError={onError} />
          <SectionsEditor report={report} onChanged={refresh} onError={onError} />
        </>
      ) : null}
    </div>
  )
}

function ReportHeaderForm({ report, onSaved, onError }: { report: LabReport; onSaved: () => void; onError: (e: unknown) => void }) {
  const [title, setTitle] = useState(report.title)
  const [conclusion, setConclusion] = useState(report.conclusion ?? '')
  const [notes, setNotes] = useState(report.notes_internes ?? '')
  useEffect(() => {
    setTitle(report.title)
    setConclusion(report.conclusion ?? '')
    setNotes(report.notes_internes ?? '')
  }, [report.id, report.title, report.conclusion, report.notes_internes])
  const dirty = title !== report.title || conclusion !== (report.conclusion ?? '') || notes !== (report.notes_internes ?? '')
  const save = useMutation({
    mutationFn: () => labReportsApi.update(report.id, { title: title.trim() || report.title, conclusion: conclusion || null, notes_internes: notes || null }),
    onSuccess: onSaved,
    onError,
  })
  return (
    <div className="lab-report-workflow__form">
      <h3 className="ds-form-section__title">Informations du rapport</h3>
      <label>Titre
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} />
      </label>
      <label>Conclusion générale
        <textarea rows={3} value={conclusion} onChange={(e) => setConclusion(e.target.value)} />
      </label>
      <label>Notes internes (non imprimées)
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div>
        <button type="button" className="btn btn-primary btn-sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </div>
  )
}

function SectionsEditor({ report, onChanged, onError }: { report: LabReport; onChanged: () => void; onError: (e: unknown) => void }) {
  const sections = report.sections ?? []
  const add = useMutation({
    mutationFn: () => labReportsApi.addSection(report.id, { conformity: 'en_attente' }),
    onSuccess: onChanged,
    onError,
  })
  return (
    <div className="lab-report-workflow__sections">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 className="ds-form-section__title">Essais du rapport ({sections.length})</h3>
        <button type="button" className="btn btn-secondary btn-sm" disabled={add.isPending} onClick={() => add.mutate()}>
          + Ajouter un essai
        </button>
      </div>
      {sections.length === 0 ? <p className="text-muted">Aucun essai : ajoutez-en au moins un avant de soumettre le rapport.</p> : null}
      {sections.map((section, index) => (
        <SectionRow key={section.id} reportId={report.id} section={section} index={index} onChanged={onChanged} onError={onError} />
      ))}
    </div>
  )
}

function SectionRow({
  reportId,
  section,
  index,
  onChanged,
  onError,
}: {
  reportId: number
  section: LabReportSection
  index: number
  onChanged: () => void
  onError: (e: unknown) => void
}) {
  const [articleId, setArticleId] = useState<number | null>(section.essai_article_id)
  const [articleSearch, setArticleSearch] = useState('')
  const [sampleId, setSampleId] = useState<number | null>(section.sample_id)
  const [foldSearch, setFoldSearch] = useState('')
  const [performedAt, setPerformedAt] = useState(section.performed_at?.slice(0, 10) ?? '')
  const [conformity, setConformity] = useState<LabReportSection['conformity']>(section.conformity ?? 'en_attente')
  const [conclusion, setConclusion] = useState(section.conclusion ?? '')
  const debouncedArticle = useDebouncedValue(articleSearch, 300)
  const debouncedFold = useDebouncedValue(foldSearch, 300)

  const articles = useQuery({
    queryKey: ['lab-report-articles', debouncedArticle],
    queryFn: () => catalogueApi.articles({ q: debouncedArticle, kind: 'product' }),
    enabled: debouncedArticle.trim().length >= 2,
  })
  const samples = useQuery({
    queryKey: ['lab-report-samples', debouncedFold],
    queryFn: () => samplesReceptionApi.search(debouncedFold),
    enabled: debouncedFold.trim().length >= 3,
  })

  const save = useMutation({
    mutationFn: () =>
      labReportsApi.updateSection(reportId, section.id, {
        essai_article_id: articleId,
        sample_id: sampleId,
        performed_at: performedAt || null,
        conformity,
        conclusion: conclusion || null,
      }),
    onSuccess: () => {
      setArticleSearch('')
      setFoldSearch('')
      onChanged()
    },
    onError,
  })
  const remove = useMutation({
    mutationFn: () => labReportsApi.removeSection(reportId, section.id),
    onSuccess: onChanged,
    onError,
  })

  const articleLabel = section.essai_article && section.essai_article.id === articleId
    ? `${section.essai_article.code} — ${section.essai_article.libelle}`
    : articles.data?.find((a) => a.id === articleId)
      ? `${articles.data.find((a) => a.id === articleId)!.code} — ${articles.data.find((a) => a.id === articleId)!.libelle}`
      : articleId ? `Article #${articleId}` : 'Aucun essai choisi'
  const sampleLabel = section.sample && section.sample.id === sampleId
    ? section.sample.fold_number
    : samples.data?.data.find((s) => s.id === sampleId)?.fold_number ?? (sampleId ? `Échantillon #${sampleId}` : 'Aucun échantillon')

  return (
    <div className="lab-report-workflow__section">
      <div className="lab-report-workflow__section-head">
        <strong>Essai {index + 1}</strong>
        <button
          type="button"
          className="btn btn-secondary btn-sm btn-danger-outline"
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm('Retirer cet essai du rapport ?')) remove.mutate()
          }}
        >
          Retirer
        </button>
      </div>
      <div className="lab-report-workflow__grid">
        <label>Essai : <em>{articleLabel}</em>
          <input placeholder="Rechercher un essai (code ou libellé)…" value={articleSearch} onChange={(e) => setArticleSearch(e.target.value)} />
          {articles.data?.length ? (
            <select size={Math.min(5, articles.data.length)} value={articleId ?? ''} onChange={(e) => setArticleId(Number(e.target.value))}>
              {articles.data.slice(0, 30).map((a) => (
                <option key={a.id} value={a.id}>{a.code} — {a.libelle}</option>
              ))}
            </select>
          ) : null}
        </label>
        <label>Échantillon : <em>{sampleLabel}</em>
          <input placeholder="N° FOLD ou transco (3 caractères min.)…" value={foldSearch} onChange={(e) => setFoldSearch(e.target.value)} />
          {samples.data?.data.length ? (
            <select size={Math.min(5, samples.data.data.length)} value={sampleId ?? ''} onChange={(e) => setSampleId(Number(e.target.value))}>
              {samples.data.data.map((s) => (
                <option key={s.id} value={s.id}>{s.fold_number ?? `#${s.id}`}{s.transco_number ? ` · ${s.transco_number}` : ''}</option>
              ))}
            </select>
          ) : null}
        </label>
        <label>Date de l’essai
          <input type="date" value={performedAt} onChange={(e) => setPerformedAt(e.target.value)} />
        </label>
        <label>Conformité
          <select value={conformity} onChange={(e) => setConformity(e.target.value as LabReportSection['conformity'])}>
            <option value="en_attente">En attente</option>
            <option value="conforme">Conforme</option>
            <option value="non_conforme">Non conforme</option>
          </select>
        </label>
      </div>
      <label>Conclusion de l’essai
        <textarea rows={2} value={conclusion} onChange={(e) => setConclusion(e.target.value)} />
      </label>
      <div>
        <button type="button" className="btn btn-primary btn-sm" disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer l’essai'}
        </button>
      </div>
    </div>
  )
}
