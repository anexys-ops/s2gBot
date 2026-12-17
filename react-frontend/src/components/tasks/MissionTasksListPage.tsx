import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { missionTasksApi, planningTerrainApi, taskTestFormsApi, type MissionTask, type MissionTaskSample } from '../../api/client'
import { useAuth } from '../../contexts/AuthContext'
import { canManageValidation } from '../../lib/rolePermissions'
import ModuleEntityShell from '../module/ModuleEntityShell'
import Modal from '../Modal'
import SearchableSelect from '../ds/SearchableSelect'
import { TASK_FILTERS, getTaskStatutMeta } from '../../lib/missionTaskStatuts'
import StatusBadge from '../ds/StatusBadge'
import { dateInputFromApi, formatAppDate } from '../../lib/appLocale'
import { formatTechnicienOption } from '../../lib/userRolePresentation'
import { sampleCountFromTaskForms, sampleNaturesFromTaskForms } from '../../lib/taskSampleCount'
import TaskTestFormResults from './TaskTestFormResults'
import TaskRapportSection, { isRapportTask } from './TaskRapportSection'

/** Statuts qu'un technicien peut poser lui-même ; les autres (gel, replanification) sont réservés au responsable. */
const MANAGER_FREE_STATUTS: string[] = ['todo', 'in_progress', 'paused', 'done', 'rejected']

export type MissionTasksContext = 'labo' | 'terrain' | 'ingenieur'

const CONTEXT_META: Record<MissionTasksContext, {
  title: string
  moduleBarLabel: string
  parentLabel: string
  parentTo: string
  type: 'labo' | 'technicien' | 'ingenieur'
}> = {
  labo: {
    title: 'Tâches laboratoire',
    moduleBarLabel: 'Laboratoire — Tâches',
    parentLabel: 'Laboratoire',
    parentTo: '/labo',
    type: 'labo',
  },
  terrain: {
    title: 'Tâches terrain',
    moduleBarLabel: 'Terrain — Tâches',
    parentLabel: 'Terrain',
    parentTo: '/terrain',
    type: 'technicien',
  },
  ingenieur: {
    title: 'Tâches ingénieur',
    moduleBarLabel: 'Ingénierie — Tâches',
    parentLabel: 'Ingénierie',
    parentTo: '/ingenierie/odm',
    type: 'ingenieur',
  },
}

export function taskFilterKey(statut: MissionTask['statut']): string {
  return statut === 'paused' ? 'in_progress' : statut
}

export function taskReferenceDate(task: Pick<MissionTask, 'planned_date' | 'due_date'>): string {
  return dateInputFromApi(task.planned_date ?? task.due_date) || ''
}

export function taskDelayDays(
  task: Pick<MissionTask, 'statut' | 'planned_date' | 'due_date'>,
  today = new Date(),
): number | null {
  if (['done', 'validated', 'rejected'].includes(task.statut)) return null
  const date = taskReferenceDate(task)
  if (!date) return null
  const [year, month, day] = date.split('-').map(Number)
  const planned = new Date(year, month - 1, day)
  const current = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const days = Math.floor((current.getTime() - planned.getTime()) / 86_400_000)
  return days > 0 ? days : 0
}

export function normalizePvNumbers(values: string | string[]): string[] {
  const entries = (Array.isArray(values) ? values : [values])
    .flatMap((value) => value.split(/[\n,;]+/))
    .map((value) => value.trim())
    .filter(Boolean)

  const seen = new Set<string>()
  return entries.filter((value) => {
    const key = value.toLocaleLowerCase('fr')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function taskQuantityUnit(task: MissionTask, context: MissionTasksContext): { value: string; source: string } {
  const taskUnit = task.quantity_unit?.trim()
  if (taskUnit) return { value: taskUnit, source: 'Tâche' }

  const articleUnit = task.ordreMissionLigne?.article?.unite?.trim()
  if (articleUnit) return { value: articleUnit, source: 'Produit' }

  return context === 'labo'
    ? { value: 'echantillon', source: 'Valeur par défaut' }
    : { value: 'point', source: 'Valeur par défaut' }
}

function taskLabel(task: MissionTask): string {
  const ligne = task.ordreMissionLigne
  return ligne?.articleAction?.libelle || ligne?.libelle || ligne?.article?.libelle || 'Tâche sans libellé'
}

type TaskProduitGroup = { key: string; label: string; tasks: MissionTask[] }
type TaskJalonGroup = { key: string; label: string; produits: TaskProduitGroup[]; count: number }
type TaskDossierGroup = {
  key: string
  reference: string
  client: string
  site: string
  jalons: TaskJalonGroup[]
  count: number
}

function taskProduitLabel(task: MissionTask): string {
  const article = task.ordreMissionLigne?.article
  if (article) return article.code ? `${article.code} — ${article.libelle}` : article.libelle
  return taskLabel(task)
}

export type TaskSortMode = 'date_desc' | 'date_asc' | 'dossier'

export const TASK_SORT_OPTIONS: { value: TaskSortMode; label: string }[] = [
  { value: 'date_desc', label: 'Date de programmation (plus récente)' },
  { value: 'date_asc', label: 'Date de programmation (plus ancienne)' },
  { value: 'dossier', label: 'N° de dossier' },
]

/** Chantier d'une tâche : celui de l'OdM, à défaut celui du dossier. */
function taskSite(task: MissionTask): { id: number; name: string } | null {
  const om = task.ordreMissionLigne?.ordreMission
  const site = om?.site ?? (om?.dossier ?? om?.bonCommande?.dossier)?.site
  return site?.id ? { id: site.id, name: site.name } : null
}

/** Date de programmation la plus récente d'un ensemble de tâches ('' si aucune). */
function latestDate(tasks: MissionTask[]): string {
  return tasks.reduce((max, task) => {
    const date = taskReferenceDate(task)
    return date > max ? date : max
  }, '')
}

/** Comparateur de dates : les groupes / tâches sans date passent toujours en dernier. */
function compareDates(a: string, b: string, mode: TaskSortMode): number {
  if (a === b) return 0
  if (!a) return 1
  if (!b) return -1
  return mode === 'date_asc' ? a.localeCompare(b) : b.localeCompare(a)
}

export function groupTasksByDossierJalonProduit(tasks: MissionTask[], sortMode: TaskSortMode = 'date_desc'): TaskDossierGroup[] {
  const dossiers = new Map<string, TaskDossierGroup>()
  for (const task of tasks) {
    const om = task.ordreMissionLigne?.ordreMission
    const dossier = om?.dossier ?? om?.bonCommande?.dossier
    const dossierId = om?.dossier_id ?? om?.bonCommande?.dossier_id
    const dossierKey = dossierId ? `dossier-${dossierId}` : `om-${om?.id ?? task.id}`
    let group = dossiers.get(dossierKey)
    if (!group) {
      group = {
        key: dossierKey,
        reference: dossier?.reference ?? (om ? `Sans dossier · ${om.numero}` : 'Sans dossier'),
        client: om?.client?.name ?? 'Client non renseigné',
        site: om?.site?.name ?? 'Chantier non renseigné',
        jalons: [],
        count: 0,
      }
      dossiers.set(dossierKey, group)
    }
    const jalon = task.jalon_context
    const jalonKey = jalon?.id || jalon?.label || 'sans-jalon'
    let jalonGroup = group.jalons.find((item) => item.key === jalonKey)
    if (!jalonGroup) {
      jalonGroup = {
        key: jalonKey,
        label: jalon ? `${jalon.code ? `${jalon.code} — ` : ''}${jalon.label}` : 'Tâches sans jalon',
        produits: [],
        count: 0,
      }
      group.jalons.push(jalonGroup)
    }
    const article = task.ordreMissionLigne?.article
    const produitKey = article?.id ? `article-${article.id}` : (taskProduitLabel(task) || 'sans-produit')
    let produitGroup = jalonGroup.produits.find((item) => item.key === produitKey)
    if (!produitGroup) {
      produitGroup = { key: produitKey, label: taskProduitLabel(task), tasks: [] }
      jalonGroup.produits.push(produitGroup)
    }
    produitGroup.tasks.push(task)
    jalonGroup.count += 1
    group.count += 1
  }
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'fr', { numeric: true })
  const byReference = (a: TaskDossierGroup, b: TaskDossierGroup) => a.reference.localeCompare(b.reference, 'fr', { numeric: true })
  const allTasks = (group: TaskDossierGroup | TaskJalonGroup): MissionTask[] =>
    'jalons' in group ? group.jalons.flatMap(allTasks) : group.produits.flatMap((p) => p.tasks)

  if (sortMode === 'dossier') {
    return [...dossiers.values()].sort(byReference).map((group) => ({
      ...group,
      jalons: group.jalons.sort(byLabel).map((jalon) => ({ ...jalon, produits: jalon.produits.sort(byLabel) })),
    }))
  }

  // Tri par date de programmation : dossiers, jalons, produits et tâches selon leur date la plus récente.
  return [...dossiers.values()]
    .sort((a, b) => compareDates(latestDate(allTasks(a)), latestDate(allTasks(b)), sortMode) || byReference(a, b))
    .map((group) => ({
      ...group,
      jalons: group.jalons
        .sort((a, b) => compareDates(latestDate(allTasks(a)), latestDate(allTasks(b)), sortMode) || byLabel(a, b))
        .map((jalon) => ({
          ...jalon,
          produits: jalon.produits
            .map((produit) => ({
              ...produit,
              tasks: [...produit.tasks].sort((a, b) => compareDates(taskReferenceDate(a), taskReferenceDate(b), sortMode) || b.id - a.id),
            }))
            .sort((a, b) => compareDates(latestDate(a.tasks), latestDate(b.tasks), sortMode) || byLabel(a, b)),
        })),
    }))
}

function DelayCell({ task }: { task: MissionTask }) {
  const date = taskReferenceDate(task)
  if (!date) return <span className="text-muted">Non programmée</span>
  if (['done', 'validated', 'rejected'].includes(task.statut)) {
    return <span className="text-muted">—</span>
  }
  const delay = taskDelayDays(task)
  if (delay && delay > 0) {
    return <span className="mission-task-list__delay mission-task-list__delay--late">+{delay} jour{delay > 1 ? 's' : ''}</span>
  }
  return <span className="mission-task-list__delay mission-task-list__delay--ok">Dans les délais</span>
}

/** PV de la tâche, sinon ceux des missions terrain dont viennent ses FOLD (tâche labo). */
function taskPvNumbers(task: MissionTask): string[] {
  if (task.pv_numbers?.length) return task.pv_numbers
  return [...new Set((task.samples ?? []).flatMap((s) => s.task?.pv_numbers ?? []))]
}

/** Code affiché pour un FOLD : le transco n'est plus montré dans ce circuit (remarque V10 n° 2). */
function sampleCodeLabel(s: MissionTaskSample): string {
  return s.fold_number ?? `#${s.id}`
}

export function TaskEditModal({ task, context, onClose }: { task: MissionTask; context: MissionTasksContext; onClose: () => void }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const om = task.ordreMissionLigne?.ordreMission
  const isTaskManager = canManageValidation(user)
  const [assignedUserId, setAssignedUserId] = useState(task.assigned_user_id ? String(task.assigned_user_id) : '')
  const [plannedDate, setPlannedDate] = useState(taskReferenceDate(task))
  const [statut, setStatut] = useState(task.statut)
  const [pvNumbers, setPvNumbers] = useState(() => normalizePvNumbers(task.pv_numbers ?? []))
  const [pvDraft, setPvDraft] = useState('')
  const quantityUnit = taskQuantityUnit(task, context)
  const [quantityCount, setQuantityCount] = useState(String(task.sample_natures?.length || task.quantity_count || Math.min(1, task.remaining_quantity ?? 1)))
  // Nature de chaque échantillon : imprimée sur son étiquette avec le n° de PV (remarque V6 n° 1).
  const [sampleNatures, setSampleNatures] = useState<string[]>(task.sample_natures ?? [])
  const [message, setMessage] = useState('')
  const [showValidatePanel, setShowValidatePanel] = useState(false)
  const [validateConform, setValidateConform] = useState(true)
  const [validateValueFinal, setValidateValueFinal] = useState('')
  const [validateConclusion, setValidateConclusion] = useState('')
  const [validateObservations, setValidateObservations] = useState('')
  const [correctionNotes, setCorrectionNotes] = useState<Record<number, string>>({})
  const [activeTab, setActiveTab] = useState<'suivi' | 'essais'>('suivi')
  const [localSamples, setLocalSamples] = useState<MissionTaskSample[]>(task.samples ?? [])
  const [noFoldRequired, setNoFoldRequired] = useState(task.no_fold_required ?? false)
  const [foldForce, setFoldForce] = useState(false)
  const [foldDraft, setFoldDraft] = useState('')
  // FOLD rattaché automatiquement à la mission : affiché directement, sélection seulement sur demande.
  const [showFoldPicker, setShowFoldPicker] = useState((task.samples ?? []).length === 0)

  const { data: availableSamples = [] } = useQuery({
    queryKey: ['available-samples', task.id, foldForce],
    queryFn: () => missionTasksApi.availableSamples(task.id, foldForce),
    enabled: context === 'labo' && showFoldPicker,
  })

  const attachedIds = useMemo(() => new Set(localSamples.map((s) => s.id)), [localSamples])
  const filteredAvailable = useMemo(() => {
    const term = foldDraft.trim().toLowerCase()
    if (!term) return availableSamples
    return availableSamples.filter((s) =>
      s.fold_number?.toLowerCase().includes(term) || s.transco_number?.toLowerCase().includes(term))
  }, [availableSamples, foldDraft])

  const attachSample = useMutation({
    mutationFn: (sampleId: number) => missionTasksApi.attachSamples(task.id, [sampleId], foldForce),
    onSuccess: async (updated) => {
      setLocalSamples(updated.samples ?? [])
      setFoldDraft('')
      await refresh()
    },
  })
  const detachSample = useMutation({
    mutationFn: (sampleId: number) => missionTasksApi.detachSample(task.id, sampleId),
    onSuccess: async (updated) => {
      setLocalSamples(updated.samples ?? [])
      await refresh()
    },
  })
  const noFoldMut = useMutation({
    mutationFn: (value: boolean) => missionTasksApi.update(task.id, { no_fold_required: value }),
    onSuccess: async () => { await refresh() },
  })
  const hasFoldCoverage = noFoldRequired || localSamples.length > 0

  const { data: taskForms } = useQuery({
    queryKey: ['task-test-forms', task.id],
    queryFn: () => taskTestFormsApi.list(task.id),
  })
  const formSampleCount = useMemo(() => sampleCountFromTaskForms(taskForms?.forms), [taskForms])
  const [quantityCountTouched, setQuantityCountTouched] = useState(false)
  // Une étiquette par échantillon : on reprend le « Nombre d'échantillons » saisi dans le
  // formulaire d'essai tant que l'utilisateur n'a pas modifié le champ lui-même.
  const formNatures = useMemo(() => sampleNaturesFromTaskForms(taskForms?.forms), [taskForms])
  useEffect(() => {
    if (quantityCountTouched || task.reception_generated_at || task.sample_natures?.length) return
    if (formNatures.length) {
      setQuantityCount(String(formNatures.length))
      setSampleNatures(formNatures)
    } else if (formSampleCount) {
      setQuantityCount(String(formSampleCount.count))
    }
  }, [formNatures, formSampleCount, quantityCountTouched, task.reception_generated_at, task.sample_natures])
  const natureCount = Math.max(0, Math.min(200, Math.floor(Number(quantityCount) || 0)))
  const review = useMutation({
    mutationFn: ({ typeId, decision, correctionNote }: { typeId: number; decision: 'validate' | 'correction'; correctionNote?: string }) =>
      taskTestFormsApi.review(task.id, typeId, decision, correctionNote),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['task-test-forms', task.id] })
      await queryClient.invalidateQueries({ queryKey: ['mission-tasks-list', context] })
      setMessage('Formulaire mis à jour.')
    },
  })

  const openFormPhoto = async (photoId: number) => {
    try {
      const blob = await taskTestFormsApi.photo(photoId)
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener,noreferrer')
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (error) {
      setMessage((error as Error).message)
    }
  }

  const addPvNumbers = () => {
    const next = normalizePvNumbers([...pvNumbers, pvDraft])
    setPvNumbers(next)
    setPvDraft('')
    return next
  }

  const { data: technicians = [] } = useQuery({
    queryKey: ['task-technicians', context],
    queryFn: () => planningTerrainApi.techniciens(context),
    staleTime: 60_000,
  })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['mission-tasks-list', context] })
    await queryClient.invalidateQueries({ queryKey: ['mission-tasks'] })
  }

  // Un seul bouton "Enregistrer" : sauvegarde toujours les champs de suivi, et
  // déclenche en plus automatiquement la clôture/préparation des étiquettes
  // dès que des PV + une quantité valides sont saisis (plus besoin d'un
  // second bouton "Clôturer et préparer les étiquettes").
  const save = useMutation({
    mutationFn: async () => {
      await missionTasksApi.update(task.id, {
        assigned_user_id: assignedUserId ? Number(assignedUserId) : null,
        planned_date: plannedDate || null,
        statut,
      })
      const pv = normalizePvNumbers([...pvNumbers, pvDraft])
      if (context === 'terrain' && !task.reception_generated_at && pv.length > 0 && Number(quantityCount) >= 1) {
        const result = await missionTasksApi.closeReception(task.id, {
          pv_numbers: pv,
          quantity_unit: quantityUnit.value,
          quantity_count: Number(quantityCount),
          sample_natures: Array.from({ length: natureCount }, (_, i) => (sampleNatures[i] ?? '').trim()),
        })
        return { closed: true as const, samplesCreated: result.samples_created }
      }
      return { closed: false as const }
    },
    onSuccess: async (result) => {
      await refresh()
      setMessage(
        result.closed
          ? `${result.samplesCreated || task.quantity_count || 0} étiquette(s) transmise(s), en attente de réception au laboratoire.`
          : 'Modifications enregistrées.',
      )
      window.setTimeout(onClose, 1200)
    },
  })

  const duplicate = useMutation({
    mutationFn: () => missionTasksApi.duplicate(task.id),
    onSuccess: async () => {
      await refresh()
      setMessage('Nouvelle tâche ajoutée sur le reliquat du bon de commande.')
    },
  })

  const validateTask = useMutation({
    mutationFn: () => missionTasksApi.validate(task.id, {
      is_conform: validateConform,
      value_final: validateValueFinal.trim() ? Number(validateValueFinal) : undefined,
      conclusion: validateConclusion.trim() || undefined,
      observations: validateObservations.trim() || undefined,
    }),
    onSuccess: async () => {
      await refresh()
      setShowValidatePanel(false)
      setMessage('Tâche validée.')
      window.setTimeout(onClose, 1200)
    },
  })

  const error = save.error || duplicate.error || attachSample.error || detachSample.error || validateTask.error
  const pvCount = normalizePvNumbers([...pvNumbers, pvDraft]).length
  const maxQuantity = task.reception_generated_at ? (task.quantity_count ?? 1) : (task.remaining_quantity ?? task.ordered_quantity ?? 1)

  return (
    <Modal title={`${task.unique_number ?? `Tâche ${task.id}`} — ${taskLabel(task)}`} onClose={onClose} size="xl">
      {task.jalon_context || om ? (
        <div className="mission-task-modal__topbar">
          {task.jalon_context ? <p className="mission-task-modal__jalon">Jalon : {task.jalon_context.label}</p> : <span />}
          {om ? (
            <button type="button" onClick={() => navigate(`/ordres-mission/${om.id}`)}>
              ↗ Ouvrir l'OM {om.numero}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="terrain-mesures-tabs" role="tablist" aria-label="Sections de la tâche">
        <button type="button" role="tab" aria-selected={activeTab === 'suivi'} className={`terrain-mesures-tab${activeTab === 'suivi' ? ' is-active' : ''}`} onClick={() => setActiveTab('suivi')}>Suivi de la tâche</button>
        <button type="button" role="tab" aria-selected={activeTab === 'essais'} className={`terrain-mesures-tab${activeTab === 'essais' ? ' is-active' : ''}`} onClick={() => setActiveTab('essais')}>Essais et résultats{taskForms?.forms?.length ? ` (${taskForms.forms.length})` : ''}</button>
      </div>
      {activeTab === 'suivi' && <>
      <div className="mission-task-modal__grid">
        <label>Technicien assigné
          <SearchableSelect
            options={technicians.map((technician) => ({
              id: technician.id,
              label: formatTechnicienOption(technician),
            }))}
            value={assignedUserId}
            onChange={(val) => setAssignedUserId(String(val))}
            disabled={!isTaskManager}
            placeholder="Rechercher un technicien…"
            emptyLabel="Non assigné"
          />
        </label>
        <label>Date programmée
          <input type="date" value={plannedDate} onChange={(event) => setPlannedDate(event.target.value)} />
        </label>
        <label>Statut
          <select value={statut} onChange={(event) => setStatut(event.target.value as MissionTask['statut'])}>
            {TASK_FILTERS.flatMap((filter) => filter.statuts).filter((value, index, all) => all.indexOf(value) === index)
              .filter((value) => value !== 'validated' || task.statut === 'validated')
              // Gel, replanification : réservés au responsable / admin (API MissionTaskController::update).
              .filter((value) => isTaskManager || MANAGER_FREE_STATUTS.includes(value) || value === task.statut)
              .filter((value) => context !== 'labo' || hasFoldCoverage || value === 'todo' || value === task.statut)
              .map((value) => (
                <option key={value} value={value}>{getTaskStatutMeta(value as MissionTask['statut']).label}</option>
              ))}
          </select>
          {context === 'labo' && !hasFoldCoverage ? (
            <span className="text-muted" style={{ color: '#b45309' }}>
              Rattachez un FOLD (ou cochez « pas de FOLD nécessaire ») pour pouvoir avancer cette tâche.
            </span>
          ) : null}
          {task.statut !== 'validated' ? (
            <span className="text-muted" style={{ fontSize: '0.82rem' }}>
              Pour clôturer définitivement, utilisez « Valider la tâche » ci-dessous.
            </span>
          ) : null}
        </label>
        {context === 'terrain' ? <>
        <label>Unité de quantité
          <span className="mission-task-modal__unit">
            <strong>{quantityUnit.value}</strong>
            <small>{quantityUnit.source}</small>
          </span>
        </label>
        <label>Nombre d’échantillons (= étiquettes)
          <input
            type="number"
            min={1}
            max={maxQuantity}
            value={quantityCount}
            onChange={(event) => {
              setQuantityCountTouched(true)
              setQuantityCount(event.target.value)
            }}
            disabled={Boolean(task.reception_generated_at)}
          />
          <span className="text-muted">Commandé : {task.ordered_quantity ?? '—'} · Déjà réceptionné : {task.received_quantity ?? 0} · Reliquat : {task.remaining_quantity ?? '—'}</span>
          {formSampleCount && !task.reception_generated_at ? (
            <span className="text-muted" style={{ fontSize: '0.82rem' }}>
              Formulaire « {formSampleCount.formName} » : {formSampleCount.count} échantillon{formSampleCount.count > 1 ? 's' : ''}
              {formSampleCount.count > maxQuantity ? ` — au-delà du reliquat (${maxQuantity}), ajustez la quantité.` : ' — une étiquette par échantillon.'}
            </span>
          ) : null}
        </label>
        {natureCount > 0 ? (
          <fieldset className="mission-task-modal__natures" style={{ gridColumn: '1 / -1' }} disabled={Boolean(task.reception_generated_at)}>
            <legend>Nature de chaque échantillon <small className="text-muted">(imprimée sur l’étiquette avec le n° de PV)</small></legend>
            {Array.from({ length: natureCount }, (_, i) => (
              <label key={i}>
                Échantillon {i + 1}
                <input
                  value={sampleNatures[i] ?? ''}
                  maxLength={191}
                  placeholder="ex. GNF2 0/40mm"
                  onChange={(event) => {
                    setQuantityCountTouched(true)
                    const value = event.target.value
                    setSampleNatures((current) => {
                      const next = [...current]
                      while (next.length <= i) next.push('')
                      next[i] = value
                      return next
                    })
                  }}
                />
              </label>
            ))}
          </fieldset>
        ) : null}
        <label className="mission-task-modal__pv">Numéro(s) de PV
          {pvNumbers.length > 0 ? (
            <span className="mission-task-modal__badges" aria-label="Numéros de PV ajoutés">
              {pvNumbers.map((pv) => (
                <span key={pv.toLocaleLowerCase('fr')} className="mission-task-modal__badge">
                  {pv}
                  {!task.reception_generated_at ? (
                    <button type="button" aria-label={`Supprimer le PV ${pv}`} onClick={() => setPvNumbers((current) => current.filter((value) => value !== pv))}>×</button>
                  ) : null}
                </span>
              ))}
            </span>
          ) : null}
          {!task.reception_generated_at ? (
            <span className="mission-task-modal__pv-entry">
              <input
                type="text"
                value={pvDraft}
                onChange={(event) => setPvDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
                    event.preventDefault()
                    addPvNumbers()
                  }
                }}
                onBlur={() => { if (pvDraft.trim()) addPvNumbers() }}
                placeholder="Saisir un numéro de PV"
              />
              <button type="button" className="btn btn-secondary" disabled={!pvDraft.trim()} onMouseDown={(event) => event.preventDefault()} onClick={addPvNumbers}>Ajouter</button>
            </span>
          ) : null}
          <span className="text-muted">{pvCount} numéro{pvCount !== 1 ? 's' : ''} de PV saisi{pvCount !== 1 ? 's' : ''}</span>
        </label>
        </> : null}
      </div>
      {context === 'labo' ? (
        <div className="mission-task-modal__grid" style={{ marginTop: '0.75rem' }}>
          <label className="mission-task-modal__pv" style={{ gridColumn: '1 / -1' }}>
            FOLD (prélèvements) à travailler
            {localSamples.length > 0 ? (
              <span className="mission-task-modal__fold-list" aria-label="FOLD rattachés">
                {localSamples.map((s) => (
                  <span key={s.id} className="mission-task-modal__fold-card">
                    <strong>{s.fold_number ?? `#${s.id}`}</strong>
                    <span>
                      {s.received_at
                        ? <>Réceptionné le {formatAppDate(s.received_at)}</>
                        : <span className="text-muted">En attente de réception au labo</span>}
                    </span>
                    {s.task ? (
                      <span className="text-muted">
                        Mission terrain {s.task.unique_number ?? `#${s.task.id}`}
                        {s.task.statut ? ` · ${getTaskStatutMeta(s.task.statut as MissionTask['statut']).label}` : ''}
                        {s.task.pv_numbers?.length ? ` · PV ${s.task.pv_numbers.join(', ')}` : ''}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label={`Détacher ${s.fold_number ?? s.id}`}
                      disabled={detachSample.isPending}
                      onClick={() => detachSample.mutate(s.id)}
                    >Détacher</button>
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-muted">Aucun FOLD rattaché pour l'instant.</span>
            )}

            {localSamples.length > 0 && !showFoldPicker ? (
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: '0.5rem', alignSelf: 'flex-start' }} onClick={() => setShowFoldPicker(true)}>
                Changer / ajouter un FOLD
              </button>
            ) : null}

            {showFoldPicker ? <>
            <span className="mission-task-modal__pv-entry" style={{ marginTop: '0.5rem' }}>
              <input
                type="text"
                value={foldDraft}
                onChange={(event) => setFoldDraft(event.target.value)}
                placeholder="Rechercher un FOLD…"
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontWeight: 400 }}>
                <input type="checkbox" checked={foldForce} onChange={(event) => setFoldForce(event.target.checked)} />
                Forcer (autres jalons)
              </label>
            </span>

            <span className="mission-task-modal__badges" aria-label="FOLD disponibles" style={{ marginTop: '0.4rem' }}>
              {filteredAvailable.filter((s) => !attachedIds.has(s.id)).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="mission-task-modal__badge mission-task-modal__badge--pickable"
                  disabled={attachSample.isPending}
                  onClick={() => attachSample.mutate(s.id)}
                  title={s.received_at ? `Réceptionné le ${formatAppDate(s.received_at)}` : undefined}
                >
                  + {s.fold_number ?? s.transco_number ?? `#${s.id}`}
                </button>
              ))}
              {filteredAvailable.length === 0 ? (
                <span className="text-muted">
                  {foldForce ? 'Aucun FOLD disponible.' : "Aucun FOLD réceptionné pour ce jalon — cochez « Forcer » pour choisir dans un autre jalon."}
                </span>
              ) : null}
            </span>

            </> : null}

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.5rem', fontWeight: 400 }}>
              <input
                type="checkbox"
                checked={noFoldRequired}
                disabled={noFoldMut.isPending}
                onChange={(event) => {
                  setNoFoldRequired(event.target.checked)
                  noFoldMut.mutate(event.target.checked)
                }}
              />
              Pas de FOLD nécessaire pour cette tâche
            </label>
          </label>
        </div>
      ) : null}
      {isRapportTask(task) ? <TaskRapportSection task={task} onDone={() => { setMessage('Rapport transmis en Référencement.'); void refresh() }} /> : null}
      {task.statut !== 'validated' && showValidatePanel ? (
        <div className="card" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>Valider la tâche</h4>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <input type="checkbox" checked={validateConform} onChange={(event) => setValidateConform(event.target.checked)} />
            Résultat conforme
          </label>
          <label>Valeur finale (optionnel)
            <input type="text" inputMode="decimal" value={validateValueFinal} onChange={(event) => setValidateValueFinal(event.target.value.replace(',', '.'))} />
          </label>
          <label>Conclusion (optionnel)
            <input type="text" value={validateConclusion} onChange={(event) => setValidateConclusion(event.target.value)} />
          </label>
          <label>Observations (optionnel)
            <textarea value={validateObservations} onChange={(event) => setValidateObservations(event.target.value)} rows={2} />
          </label>
          <div className="crud-actions">
            <button type="button" className="btn btn-primary" disabled={validateTask.isPending} onClick={() => validateTask.mutate()}>
              {validateTask.isPending ? 'Validation…' : 'Confirmer la validation'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setShowValidatePanel(false)}>Annuler</button>
          </div>
        </div>
      ) : null}
      {message ? <p className="success">{message}</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}
      <div className="mission-task-modal__actions">
        {(task.remaining_quantity ?? 0) > 0 && task.reception_generated_at ? <button type="button" className="btn btn-secondary" disabled={duplicate.isPending} onClick={() => duplicate.mutate()}>Ajouter une tâche sur le reliquat</button> : null}
        {task.statut !== 'validated' && !showValidatePanel && isTaskManager ? (
          <button type="button" className="btn btn-secondary" onClick={() => setShowValidatePanel(true)}>Valider la tâche</button>
        ) : null}
        <button type="button" className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
      </>}
      {activeTab === 'essais' && <section className="card" style={{ padding: '1rem', marginTop: '1rem' }}>
        <h3>Formulaires d’essai et résultats</h3>
        <TaskTestFormResults
          forms={taskForms?.forms ?? []}
          taskId={task.id}
          onOpenPhoto={(photoId) => void openFormPhoto(photoId)}
          canFill={user?.id === task.assigned_user_id && !['validated', 'rejected'].includes(task.statut)}
          renderActions={(form) =>
            (user?.role === 'lab_admin' || user?.role === 'responsable') && user?.id !== task.assigned_user_id && form.submission?.status === 'submitted' ? <div className="crud-actions">
              <input placeholder="Motif de correction" value={correctionNotes[form.test_type.id] ?? ''} onChange={(event) => setCorrectionNotes((current) => ({ ...current, [form.test_type.id]: event.target.value }))} />
              <button type="button" className="btn btn-secondary btn-sm" disabled={review.isPending || !(correctionNotes[form.test_type.id] ?? '').trim()} onClick={() => review.mutate({ typeId: form.test_type.id, decision: 'correction', correctionNote: correctionNotes[form.test_type.id] })}>Demander correction</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={review.isPending} onClick={() => review.mutate({ typeId: form.test_type.id, decision: 'validate' })}>Valider le formulaire</button>
            </div> : null
          }
        />
        {review.isError ? <p className="error">{(review.error as Error).message}</p> : null}
      </section>}
    </Modal>
  )
}

export default function MissionTasksListPage({ context }: { context: MissionTasksContext }) {
  const meta = CONTEXT_META[context]
  const [searchParams, setSearchParams] = useSearchParams()
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [clientFilter, setClientFilter] = useState('')
  const [siteFilter, setSiteFilter] = useState('')
  const [sortMode, setSortMode] = useState<TaskSortMode>('date_desc')
  const [technicianFilter, setTechnicianFilter] = useState('')
  // Remarque V10 n° 4 : suivi des tâches par ordre de mission.
  const [omFilter, setOmFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selectedTask, setSelectedTask] = useState<MissionTask | null>(null)
  const [closedDossiers, setClosedDossiers] = useState<Set<string>>(new Set())
  const [openedGroups, setOpenedGroups] = useState<Set<string>>(new Set())
  // Validation groupée des tâches labo (remarque V6 n° 5).
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [bulkMessage, setBulkMessage] = useState<string | null>(null)

  const toggleDossier = (key: string) => setClosedDossiers((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })
  const toggleGroup = (key: string) => setOpenedGroups((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })

  const { data: tasks = [], isLoading, error } = useQuery({
    queryKey: ['mission-tasks-list', context],
    queryFn: () => context === 'labo'
      ? missionTasksApi.laboBoard()
      : missionTasksApi.terrainBoard({ type: meta.type }),
    staleTime: 30_000,
  })

  useEffect(() => {
    const requestedTaskId = Number(searchParams.get('task'))
    if (!requestedTaskId || selectedTask?.id === requestedTaskId) return
    const requestedTask = tasks.find((task) => task.id === requestedTaskId)
    if (requestedTask) setSelectedTask(requestedTask)
  }, [searchParams, selectedTask, tasks])

  const closeTaskModal = () => {
    setSelectedTask(null)
    if (!searchParams.has('task')) return
    const next = new URLSearchParams(searchParams)
    next.delete('task')
    setSearchParams(next, { replace: true })
  }

  const counts = useMemo(() => {
    const result: Record<string, number> = {}
    for (const filter of TASK_FILTERS) {
      const statuts: readonly string[] = filter.statuts
      result[filter.key] = tasks.filter((task) => statuts.includes(task.statut)).length
    }
    return result
  }, [tasks])

  const clients = useMemo(() => [...new Map(tasks.flatMap((task) => {
    const client = task.ordreMissionLigne?.ordreMission?.client
    return client ? [[client.id, client.name] as const] : []
  })).entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr')), [tasks])
  const sites = useMemo(() => [...new Map(tasks.flatMap((task) => {
    const site = taskSite(task)
    return site ? [[site.id, site.name] as const] : []
  })).entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr')), [tasks])
  const technicians = useMemo(() => [...new Map(tasks.flatMap((task) => {
    const technician = task.assignedUser
    return technician ? [[technician.id, technician.name] as const] : []
  })).entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr')), [tasks])

  const ordresMission = useMemo(() => [...new Map(tasks.flatMap((task) => {
    const om = task.ordreMissionLigne?.ordreMission
    return om?.id ? [[om.id, om.numero ?? `OM #${om.id}`] as const] : []
  })).entries()].sort((a, b) => String(b[1]).localeCompare(String(a[1]), 'fr')), [tasks])

  const displayed = useMemo(() => tasks.filter((task) => {
    if (statusFilter && taskFilterKey(task.statut) !== statusFilter) return false
    const om = task.ordreMissionLigne?.ordreMission
    const dossier = om?.dossier ?? om?.bonCommande?.dossier
    if (clientFilter && String(om?.client?.id ?? '') !== clientFilter) return false
    if (siteFilter && String(taskSite(task)?.id ?? '') !== siteFilter) return false
    if (technicianFilter && String(task.assigned_user_id ?? '') !== technicianFilter) return false
    if (omFilter && String(om?.id ?? '') !== omFilter) return false
    const date = taskReferenceDate(task)
    if (dateFrom && (!date || date < dateFrom)) return false
    if (dateTo && (!date || date > dateTo)) return false
    const query = search.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr')
    if (!query) return true
    const searchable = [
      task.unique_number, taskLabel(task), task.jalon_context?.code, task.jalon_context?.label,
      task.assignedUser?.name, om?.numero, om?.client?.name, taskSite(task)?.name,
      dossier?.reference, dossier?.titre, date, date ? formatAppDate(date) : '',
    ].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr')
    return searchable.includes(query)
  }), [tasks, statusFilter, clientFilter, siteFilter, technicianFilter, omFilter, dateFrom, dateTo, search])
  const grouped = useMemo(() => groupTasksByDossierJalonProduit(displayed, sortMode), [displayed, sortMode])
  const isLabo = context === 'labo'
  const { user: currentUser } = useAuth()
  const canBulkValidate = isLabo && (currentUser?.role === 'lab_admin' || currentUser?.role === 'responsable')
  const columnCount = canBulkValidate ? 8 : 7
  const isSelectable = (task: MissionTask) => task.statut !== 'validated' && task.statut !== 'rejected'
  const toggleTasks = (ids: number[], checked: boolean) => setSelectedIds((prev) => {
    const next = new Set(prev)
    for (const id of ids) {
      if (checked) next.add(id); else next.delete(id)
    }
    return next
  })
  const bulkQueryClient = useQueryClient()
  const bulkValidate = useMutation({
    mutationFn: () => missionTasksApi.bulkValidate({ task_ids: [...selectedIds], is_conform: true }),
    onSuccess: async (result) => {
      setSelectedIds(new Set())
      const skipped = result.skipped.length
        ? ` ${result.skipped.length} non validée(s) : ${result.skipped.map((s) => `${s.numero} (${s.motif})`).join(', ')}.`
        : ''
      setBulkMessage(`${result.validated.length} tâche(s) validée(s).${skipped}`)
      await bulkQueryClient.invalidateQueries({ queryKey: ['mission-tasks-list', context] })
      await bulkQueryClient.invalidateQueries({ queryKey: ['mission-tasks'] })
    },
    onError: (error) => setBulkMessage((error as Error).message),
  })

  return (
    <ModuleEntityShell
      shellClassName="module-shell--crm"
      breadcrumbs={[
        { label: 'Accueil', to: '/' },
        { label: meta.parentLabel, to: meta.parentTo },
        { label: meta.title },
      ]}
      moduleBarLabel={meta.moduleBarLabel}
      title={meta.title}
      subtitle={`${displayed.length} tâche${displayed.length !== 1 ? 's' : ''} affichée${displayed.length !== 1 ? 's' : ''}`}
    >
      <section className="card mission-task-list__filters" aria-label="Filtres par statut">
        <button
          type="button"
          className={`mission-task-list__filter${statusFilter === '' ? ' is-active' : ''}`}
          aria-pressed={statusFilter === ''}
          onClick={() => setStatusFilter('')}
        >
          Tous <strong>{tasks.length}</strong>
        </button>
        {TASK_FILTERS.map((filter) => {
          const selected = statusFilter === filter.key
          const color = getTaskStatutMeta(filter.key)
          return (
            <button
              key={filter.key}
              type="button"
              className={`mission-task-list__filter${selected ? ' is-active' : ''}`}
              aria-pressed={selected}
              style={{
                borderColor: color.color,
                background: selected ? color.color : color.bg,
                color: selected ? '#fff' : color.color,
              }}
              onClick={() => setStatusFilter(selected ? '' : filter.key)}
            >
              {filter.label} <strong>{counts[filter.key] ?? 0}</strong>
            </button>
          )
        })}
      </section>

      <section className="card mission-task-list__search-filters" aria-label="Rechercher des tâches">
        <label className="mission-task-list__search-field">Recherche
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tâche, dossier, client, chantier, jalon…" />
        </label>
        {!isLabo ? (
          <>
            <div className="mission-task-list__filter-field">Client
              <SearchableSelect
                options={clients.map(([id, name]) => ({ id, label: name }))}
                value={clientFilter}
                onChange={(val) => setClientFilter(val ? String(val) : '')}
                placeholder="Rechercher un client…"
                emptyLabel="Tous les clients"
              />
            </div>
            <div className="mission-task-list__filter-field">Chantier
              <SearchableSelect
                options={sites.map(([id, name]) => ({ id, label: name }))}
                value={siteFilter}
                onChange={(val) => setSiteFilter(val ? String(val) : '')}
                placeholder="Rechercher un chantier…"
                emptyLabel="Tous les chantiers"
              />
            </div>
          </>
        ) : null}
        <label>Technicien
          <select value={technicianFilter} onChange={(event) => setTechnicianFilter(event.target.value)}>
            <option value="">Tous les techniciens</option>
            {technicians.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="mission-task-list__filter-field">Ordre de mission
          <SearchableSelect
            options={ordresMission.map(([id, numero]) => ({ id, label: numero }))}
            value={omFilter}
            onChange={(val) => setOmFilter(val ? String(val) : '')}
            placeholder="Rechercher un OM…"
            emptyLabel="Tous les ordres de mission"
          />
        </div>
        <label>Du <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /></label>
        <label>Au <input type="date" min={dateFrom || undefined} value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></label>
        <label>Trier par
          <select value={sortMode} onChange={(event) => setSortMode(event.target.value as TaskSortMode)}>
            {TASK_SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
          setSearch(''); setClientFilter(''); setSiteFilter(''); setTechnicianFilter(''); setOmFilter(''); setDateFrom(''); setDateTo(''); setStatusFilter('')
        }}>Effacer les filtres</button>
      </section>

      {isLoading ? <p className="text-muted">Chargement…</p> : null}
      {error ? <p className="error">{(error as Error).message}</p> : null}

      {canBulkValidate && (selectedIds.size > 0 || bulkMessage) ? (
        <section className="card mission-task-list__bulk" aria-live="polite">
          {selectedIds.size > 0 ? (
            <>
              <strong>{selectedIds.size} tâche{selectedIds.size > 1 ? 's' : ''} sélectionnée{selectedIds.size > 1 ? 's' : ''}</strong>
              <button type="button" className="btn btn-primary btn-sm" disabled={bulkValidate.isPending} onClick={() => { setBulkMessage(null); bulkValidate.mutate() }}>
                {bulkValidate.isPending ? 'Validation…' : 'Valider les tâches sélectionnées'}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedIds(new Set())}>Tout désélectionner</button>
            </>
          ) : null}
          {bulkMessage ? <span className="text-muted">{bulkMessage}</span> : null}
        </section>
      ) : null}

      {!isLoading && !error ? (
        <div className="card mission-task-list__table-card">
          <div className="table-wrap">
            <table className="data-table data-table--compact mission-task-list__table">
              <thead>
                <tr>
                  {canBulkValidate ? <th aria-label="Sélection" style={{ width: '2rem' }} /> : null}
                  <th>{isLabo ? 'N° tâche / Réf. labo' : 'N° tâche'}</th>
                  {isLabo ? <th>N° FOLD / PV</th> : <th>N° PV</th>}
                  <th>Tâche</th>
                  <th>Technicien assigné</th>
                  <th>Statut</th>
                  <th>Date programmée</th>
                  <th>Retard</th>
                </tr>
              </thead>
              <tbody>
                {displayed.length === 0 ? (
                  <tr><td colSpan={columnCount} className="text-muted">Aucune tâche pour ce filtre.</td></tr>
                ) : null}
                {grouped.flatMap((dossier) => {
                  const dossierOpen = !closedDossiers.has(dossier.key)
                  return [
                    <tr key={dossier.key} className="mission-task-list__dossier-row">
                      <th colSpan={columnCount} scope="rowgroup">
                        <div className="mission-task-list__group-row-inner">
                          <button
                            type="button"
                            className="mission-task-list__toggle"
                            onClick={() => toggleDossier(dossier.key)}
                            aria-expanded={dossierOpen}
                            aria-label={dossierOpen ? 'Replier le dossier' : 'Déplier le dossier'}
                          >
                            {dossierOpen ? '▾' : '▸'}
                          </button>
                          <span className="mission-task-list__dossier-title">{dossier.reference}</span>
                          {!isLabo ? <span className="mission-task-list__dossier-client" title={dossier.client}>{dossier.client}</span> : null}
                          {!isLabo ? <span className="mission-task-list__dossier-site" title={dossier.site}>{dossier.site}</span> : null}
                          <strong className="mission-task-list__dossier-count">{dossier.count} tâche{dossier.count > 1 ? 's' : ''}</strong>
                        </div>
                      </th>
                    </tr>,
                    ...(dossierOpen ? dossier.jalons.flatMap((jalon) => {
                      const jalonGroupKey = `${dossier.key}-${jalon.key}`
                      const jalonOpen = openedGroups.has(jalonGroupKey)
                      return [
                        <tr key={jalonGroupKey} className="mission-task-list__jalon-row">
                          <th colSpan={columnCount} scope="rowgroup">
                            <div className="mission-task-list__group-row-inner">
                              <button
                                type="button"
                                className="mission-task-list__toggle"
                                onClick={() => toggleGroup(jalonGroupKey)}
                                aria-expanded={jalonOpen}
                                aria-label={jalonOpen ? 'Replier le jalon' : 'Déplier le jalon'}
                              >
                                {jalonOpen ? '▾' : '▸'}
                              </button>
                              {canBulkValidate ? (() => {
                                const ids = jalon.produits.flatMap((p) => p.tasks).filter(isSelectable).map((t) => t.id)
                                const checked = ids.length > 0 && ids.every((id) => selectedIds.has(id))
                                return (
                                  <input
                                    type="checkbox"
                                    aria-label={`Sélectionner toutes les tâches du jalon ${jalon.label}`}
                                    title="Sélectionner toutes les tâches à valider de ce jalon"
                                    disabled={ids.length === 0}
                                    checked={checked}
                                    onChange={(event) => toggleTasks(ids, event.target.checked)}
                                    onClick={(event) => event.stopPropagation()}
                                  />
                                )
                              })() : null}
                              <span className="mission-task-list__jalon-label" title={jalon.label}>{jalon.label}</span>
                              <span className="mission-task-list__jalon-count">· {jalon.count} tâche{jalon.count > 1 ? 's' : ''}</span>
                            </div>
                          </th>
                        </tr>,
                        ...(jalonOpen ? jalon.produits.flatMap((produit) => {
                          const produitGroupKey = `${jalonGroupKey}-${produit.key}`
                          const produitOpen = openedGroups.has(produitGroupKey)
                          return [
                            <tr key={produitGroupKey} className="mission-task-list__produit-row">
                              <th colSpan={columnCount} scope="rowgroup">
                                <div className="mission-task-list__group-row-inner">
                                  <button
                                    type="button"
                                    className="mission-task-list__toggle"
                                    onClick={() => toggleGroup(produitGroupKey)}
                                    aria-expanded={produitOpen}
                                    aria-label={produitOpen ? 'Replier le produit' : 'Déplier le produit'}
                                  >
                                    {produitOpen ? '▾' : '▸'}
                                  </button>
                                  <span className="mission-task-list__jalon-label" title={produit.label}>{produit.label}</span>
                                  <span className="mission-task-list__jalon-count">· {produit.tasks.length} tâche{produit.tasks.length > 1 ? 's' : ''}</span>
                                </div>
                              </th>
                            </tr>,
                            ...(produitOpen ? produit.tasks.map((task) => {
                              const om = task.ordreMissionLigne?.ordreMission
                              const statut = getTaskStatutMeta(task.statut)
                              const plannedDate = taskReferenceDate(task)
                              return (
                                <tr
                                  key={task.id}
                                  className="mission-task-list__row"
                                  tabIndex={0}
                                  role="button"
                                  aria-label={`Modifier ${task.unique_number ?? `la tâche ${task.id}`}`}
                                  onClick={() => setSelectedTask(task)}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                      event.preventDefault()
                                      setSelectedTask(task)
                                    }
                                  }}
                                >
                                  {canBulkValidate ? (
                                    <td onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                                      <input
                                        type="checkbox"
                                        aria-label={`Sélectionner ${task.unique_number ?? `la tâche ${task.id}`}`}
                                        disabled={!isSelectable(task)}
                                        checked={selectedIds.has(task.id)}
                                        onChange={(event) => toggleTasks([task.id], event.target.checked)}
                                      />
                                    </td>
                                  ) : null}
                                  <td>
                                    <strong>{task.unique_number ?? `TSK-${task.id}`}</strong>
                                    {isLabo ? (
                                      <div className="mission-task-list__sub" title="Réf. labo">
                                        {task.lab_reference ? <strong>Réf. {task.lab_reference}</strong> : <span className="text-muted">Réf. labo à la réception</span>}
                                      </div>
                                    ) : null}
                                    {om ? <div className="text-muted mission-task-list__sub">{om.numero}</div> : null}
                                  </td>
                                  {isLabo ? (
                                    <td>
                                      <div>{task.samples?.length ? task.samples.map(sampleCodeLabel).join(', ') : <span className="text-muted">—</span>}</div>
                                      <div className="text-muted mission-task-list__sub">
                                        {taskPvNumbers(task).length ? `PV ${taskPvNumbers(task).join(', ')}` : '—'}
                                        {task.samples?.[0]?.task?.statut
                                          ? ` · terrain : ${getTaskStatutMeta(task.samples[0].task.statut as MissionTask['statut']).label}`
                                          : ''}
                                      </div>
                                    </td>
                                  ) : (
                                    <td>{task.pv_numbers?.length ? task.pv_numbers.join(', ') : <span className="text-muted">—</span>}</td>
                                  )}
                                  <td>
                                    <div className="mission-task-list__task" title={taskLabel(task)}>{taskLabel(task)}</div>
                                  </td>
                                  <td>{task.assignedUser?.name ?? <span className="text-muted">Non assigné</span>}</td>
                                  <td>
                                    <StatusBadge variant={statut.variant} size="sm">{statut.label}</StatusBadge>
                                  </td>
                                  <td>{plannedDate ? formatAppDate(plannedDate) : <span className="text-muted">—</span>}</td>
                                  <td><DelayCell task={task} /></td>
                                </tr>
                              )
                            }) : []),
                          ]
                        }) : []),
                      ]
                    }) : []),
                  ]
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <p className="text-muted mission-task-list__hint">
        Cliquez sur une ligne pour modifier la tâche, saisir les PV et préparer les étiquettes de réception.
      </p>
      {selectedTask ? <TaskEditModal key={selectedTask.id} task={selectedTask} context={context} onClose={closeTaskModal} /> : null}
    </ModuleEntityShell>
  )
}
