import { useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { rapportBCApi, documentPdfTemplatesApi, pdfApi, type RapportBCTask, type RapportBCVersion, type RapportBCSuivi, type DocumentPdfTemplateRow } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'
import { useAuth } from '../../contexts/AuthContext'
import Modal from '../../components/Modal'
import { hasStaffCapability } from '../../lib/staffAccess'
import StatusBadge, { rapportBcStatutBadgeProps, taskStatutBadgeProps } from '../../components/ds/StatusBadge'
import ReferencerRapportModal from '../../components/rapport-bc/ReferencerRapportModal'
import RapportSignaletiqueFields, {
  EMPTY_SIGNALETIQUE,
  signaletiquePayload,
  type RapportSignaletiqueValue,
} from '../../components/rapport-bc/RapportSignaletiqueFields'

const PAGE_GARDE_LABELS: Record<string, string> = { in_situ: 'In situ', laboratoire: 'Laboratoire' }

function StatutBadge({ statut }: { statut: string }) {
  const st = rapportBcStatutBadgeProps(statut)
  return <StatusBadge variant={st.variant} size="md">{st.label}</StatusBadge>
}

function TaskStatutBadge({ statut }: { statut: string }) {
  const st = taskStatutBadgeProps(statut)
  return <StatusBadge variant={st.variant} size="sm">{st.label}</StatusBadge>
}

export default function RapportBCDetailPage() {
  const { id } = useParams<{ id: string }>()
  const rapportId = Number(id)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)

  const canPublish = hasStaffCapability(user, 'rapport_bc.publish')

  const [editing, setEditing] = useState(false)
  const [editTitre, setEditTitre] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editStatut, setEditStatut] = useState('')
  const [uploadNotes, setUploadNotes] = useState('')
  const [showTaches, setShowTaches] = useState(false)
  const [selectedTacheIds, setSelectedTacheIds] = useState<number[]>([])
  const [newNote, setNewNote] = useState('')
  const [showValidationModal, setShowValidationModal] = useState(false)
  const [validationMessage, setValidationMessage] = useState('')
  const [showPrintModal, setShowPrintModal] = useState(false)
  const [printTemplateId, setPrintTemplateId] = useState<number | ''>('')
  const [printLoading, setPrintLoading] = useState(false)
  const [showSignaletique, setShowSignaletique] = useState(false)
  const [showReferencer, setShowReferencer] = useState(false)
  const [signaletique, setSignaletique] = useState<RapportSignaletiqueValue>(EMPTY_SIGNALETIQUE)

  const { data: rapport, isLoading } = useQuery({
    queryKey: ['rapport-bc', rapportId],
    queryFn: () => rapportBCApi.get(rapportId),
    staleTime: 15_000,
    enabled: !isNaN(rapportId),
  })

  const { data: statuts = [] } = useQuery({
    queryKey: ['rapport-bc-statuts'],
    queryFn: () => rapportBCApi.statuts(),
    staleTime: 60_000,
  })

  const { data: pdfTemplatesRes } = useQuery({
    queryKey: ['pdf-templates-rapport-bc'],
    queryFn: () => documentPdfTemplatesApi.list('rapport_bc', true),
    staleTime: 120_000,
  })
  const pdfTemplates: DocumentPdfTemplateRow[] = pdfTemplatesRes?.data ?? []

  const { data: bcTaches = [] } = useQuery({
    queryKey: ['rapport-bc-taches', rapport?.bon_commande_id],
    queryFn: () => rapportBCApi.bcTaches(rapport!.bon_commande_id),
    enabled: showTaches && !!rapport,
    staleTime: 30_000,
  })

  const { data: recap } = useQuery({
    queryKey: ['rapport-bc-recap', rapportId],
    queryFn: () => rapportBCApi.recap(rapportId),
    staleTime: 30_000,
    enabled: !isNaN(rapportId),
  })

  const updateMut = useMutation({
    mutationFn: (body: { titre?: string; statut?: string; notes?: string; tache_ids?: number[] }) =>
      rapportBCApi.update(rapportId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-list'] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-recap', rapportId] })
      setEditing(false)
    },
  })

  const signaletiqueMut = useMutation({
    mutationFn: (v: RapportSignaletiqueValue) => rapportBCApi.update(rapportId, signaletiquePayload(v, { includeReference: true })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-list-all'] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-list-filtered'] })
      void qc.invalidateQueries({ queryKey: ['rapport-bc-reference-preview'] })
      setShowSignaletique(false)
    },
  })

  const uploadMut = useMutation({
    mutationFn: ({ file, notes }: { file: File; notes?: string }) =>
      rapportBCApi.uploadVersion(rapportId, file, notes),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] })
      setUploadNotes('')
      if (fileRef.current) fileRef.current.value = ''
    },
  })

  const addMeasurementsPdfMut = useMutation({
    mutationFn: (taskId: number) => rapportBCApi.addTaskMeasurementsPdf(rapportId, taskId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] }),
  })

  const deleteVersionMut = useMutation({
    mutationFn: (versionId: number) => rapportBCApi.deleteVersion(rapportId, versionId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] }),
  })

  const deleteMut = useMutation({
    mutationFn: () => rapportBCApi.delete(rapportId),
    onSuccess: () => navigate('/rapport-bc'),
  })

  const { data: suivis = [], refetch: refetchSuivis } = useQuery({
    queryKey: ['rapport-bc-suivis', rapportId],
    queryFn: () => rapportBCApi.listSuivis(rapportId),
    staleTime: 10_000,
    enabled: !isNaN(rapportId),
  })

  const addSuiviMut = useMutation({
    mutationFn: (message: string) => rapportBCApi.addSuivi(rapportId, message),
    onSuccess: () => { void refetchSuivis(); setNewNote('') },
  })

  const requestValidationMut = useMutation({
    mutationFn: (message?: string) => rapportBCApi.requestValidation(rapportId, { message }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] })
      void refetchSuivis()
      setShowValidationModal(false)
      setValidationMessage('')
    },
  })

  const validateMut = useMutation({
    mutationFn: () => rapportBCApi.update(rapportId, { statut: 'valide' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] })
      void refetchSuivis()
    },
  })

  const rejectMut = useMutation({
    mutationFn: () => rapportBCApi.update(rapportId, { statut: 'brouillon' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rapport-bc', rapportId] })
      void refetchSuivis()
    },
  })

  if (isLoading) return <div style={{ padding: 32, color: '#6b7280' }}>Chargement…</div>
  if (!rapport) return <div style={{ padding: 32, color: '#ef4444' }}>Rapport introuvable.</div>

  // Circuit de validation paramétré : droits de modification et d'impression du statut, statuts accessibles.
  const circuit = rapport.circuit
  const peutModifier = circuit?.modification ?? true
  const peutImprimer = circuit?.impression ?? true
  const transitions = circuit?.transitions ?? []

  const startEdit = () => {
    setEditTitre(rapport.titre ?? '')
    setEditNotes(rapport.notes ?? '')
    setEditStatut(rapport.statut)
    setEditing(true)
  }

  const saveEdit = () => {
    updateMut.mutate(peutModifier ? { titre: editTitre || undefined, notes: editNotes || undefined, statut: editStatut } : { statut: editStatut })
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    uploadMut.mutate({ file, notes: uploadNotes || undefined })
  }

  const saveTaches = () => {
    updateMut.mutate({ tache_ids: selectedTacheIds })
    setShowTaches(false)
  }

  const openTaches = () => {
    setSelectedTacheIds(rapport.tache_ids ?? [])
    setShowTaches(true)
  }

  const PUBLISH_STATUTS = ['valide', 'archive']

  const openSignaletique = () => {
    setSignaletique({
      ordre_mission_id: rapport.ordre_mission_id ?? null,
      jalon_article_id: rapport.jalon_article_id ?? null,
      numero_pv: rapport.numero_pv ?? '',
      reference_labo: rapport.reference_labo ?? '',
      charge_affaires_id: rapport.charge_affaires_id ?? null,
      page_garde_type: rapport.page_garde_type ?? '',
      ref_groupe_code: rapport.ref_groupe_code ?? '',
      titre: rapport.titre ?? '',
      reference_rapport: rapport.reference_rapport ?? '',
    })
    setShowSignaletique(true)
  }

  // Remarque V10 n° 5 : le rapport final fusionne la page de garde avec le dernier rapport PDF joint.
  const hasPdfSource = (rapport.versions ?? []).some((v) => v.has_file && v.kind !== 'final' && /\.pdf$/i.test(v.original_filename ?? ''))
  const signaletiqueRows: Array<[string, string | null | undefined]> = [
    ['Référence rapport', rapport.reference_rapport],
    ['Numéro PV', rapport.numero_pv],
    ['Référence laboratoire', rapport.reference_labo],
    ['Ordre de mission', rapport.ordre_mission?.numero],
    ['Jalon', rapport.jalon ? `${rapport.jalon.libelle}${rapport.jalon.groupe_code ? ` (${rapport.jalon.groupe_code})` : ''}` : null],
    ['Client', rapport.client?.name],
    ['Chantier', rapport.chantier?.name],
    ["Chargé d'affaires", rapport.charge_affaires?.name],
    ['Type de page de garde', rapport.page_garde_type ? (PAGE_GARDE_LABELS[rapport.page_garde_type] ?? rapport.page_garde_type) : null],
  ]

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, gap: 16 }}>
        <div>
          <button onClick={() => navigate('/rapport-bc')} style={{ background: 'none', border: 'none', color: '#3b82f6', cursor: 'pointer', padding: 0, marginBottom: 8, fontSize: '0.85rem' }}>
            ← Retour aux rapports
          </button>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>{rapport.reference_rapport || rapport.numero}</h1>
          {rapport.reference_rapport && <div style={{ fontSize: '0.78rem', color: '#6b7280' }}>{rapport.numero}</div>}
          {rapport.titre && <div style={{ fontSize: '1rem', color: '#374151', marginTop: 4 }}>{rapport.titre}</div>}
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8 }}>
            {circuit?.parametre ? <StatusBadge variant="info">{circuit.statut_label}</StatusBadge> : <StatutBadge statut={rapport.statut} />}
            {rapport.bon_commande && (
              <span style={{ fontSize: '0.78rem', color: '#6b7280' }}>BC : {rapport.bon_commande.numero}</span>
            )}
            {rapport.created_by && (
              <span style={{ fontSize: '0.78rem', color: '#9ca3af' }}>par {rapport.created_by.name}</span>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {/* Demander validation (brouillon → preliminaire) */}
          {rapport.statut === 'brouillon' && (
            <button
              onClick={() => setShowValidationModal(true)}
              style={{ padding: '7px 14px', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 6, cursor: 'pointer', color: '#b45309', fontWeight: 600 }}
            >
              Demander validation
            </button>
          )}
          {/* Valider / Rejeter (lab_admin, preliminaire) */}
          {rapport.statut === 'preliminaire' && canPublish && (
            <>
              <button
                onClick={() => { if (window.confirm('Valider ce rapport ?')) validateMut.mutate() }}
                disabled={validateMut.isPending}
                style={{ padding: '7px 14px', background: '#d1fae5', border: '1px solid #6ee7b7', borderRadius: 6, cursor: 'pointer', color: '#065f46', fontWeight: 600 }}
              >
                ✓ Valider
              </button>
              <button
                onClick={() => { if (window.confirm('Rejeter ce rapport (repassera en brouillon) ?')) rejectMut.mutate() }}
                disabled={rejectMut.isPending}
                style={{ padding: '7px 14px', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 6, cursor: 'pointer', color: '#dc2626', fontWeight: 600 }}
              >
                ✕ Rejeter
              </button>
            </>
          )}
          {peutImprimer && (
            <button
              onClick={() => void rapportBCApi.openFile(rapportBCApi.finalPdfPath(rapport.id), 'rapport.pdf', 'print')}
              title="Imprime le document complet : page de garde + rapport"
              style={{ padding: '7px 14px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}
            >
              🖨 Imprimer PDF
            </button>
          )}
          {(peutModifier || transitions.length > 0) && (
            <button onClick={startEdit} style={{ padding: '7px 14px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
              {peutModifier ? 'Modifier' : 'Changer le statut'}
            </button>
          )}
          {peutModifier && (
            <button
              onClick={() => { if (window.confirm('Supprimer ce rapport ?')) deleteMut.mutate() }}
              style={{ padding: '7px 14px', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 6, cursor: 'pointer', color: '#dc2626', fontWeight: 600 }}
            >
              Supprimer
            </button>
          )}
        </div>
      </div>

      {/* Edition inline */}
      {editing && (
        <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: 16, marginBottom: 20 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>{peutModifier ? 'Modifier le rapport' : 'Changer le statut du rapport'}</div>
          {updateMut.error ? <p className="error" role="alert">{(updateMut.error as Error).message}</p> : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#374151' }}>Titre</label>
              <input type="text" value={editTitre} disabled={!peutModifier} onChange={(e) => setEditTitre(e.target.value)}
                style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#374151' }}>Statut</label>
              <select value={editStatut} onChange={(e) => setEditStatut(e.target.value)}
                style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 6 }}
              >
                {circuit?.parametre ? (
                  <>
                    <option value={rapport.statut}>{circuit.statut_label}</option>
                    {transitions.map((t) => <option key={t.code} value={t.code}>{t.libelle}</option>)}
                  </>
                ) : statuts.map((s) => {
                  const isPublishStatut = PUBLISH_STATUTS.includes(s)
                  if (isPublishStatut && !canPublish) return null
                  return <option key={s} value={s}>{rapportBcStatutBadgeProps(s).label}</option>
                })}
              </select>
              {circuit?.parametre
                ? <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: 4 }}>Statuts proposés : ceux que le circuit de validation autorise à votre groupe.{!peutModifier ? ' Ce statut n’autorise pas la modification : seul le statut peut changer.' : ''}</div>
                : !canPublish && <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: 4 }}>Les statuts Validé et Archivé sont réservés aux administrateurs.</div>}
            </div>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#374151' }}>Notes</label>
              <textarea value={editNotes} disabled={!peutModifier} onChange={(e) => setEditNotes(e.target.value)} rows={3}
                style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box', resize: 'vertical' }} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button onClick={saveEdit} disabled={updateMut.isPending}
              style={{ padding: '7px 16px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}>
              {updateMut.isPending ? 'Sauvegarde…' : 'Sauvegarder'}
            </button>
            <button onClick={() => setEditing(false)} className="btn btn-secondary">Annuler</button>
          </div>
        </div>
      )}

      {/* Signalétique */}
      <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 20 }}>
        {!hasPdfSource ? (
          <div role="status" style={{ marginBottom: 12, fontSize: '0.82rem', padding: '8px 12px', borderRadius: 6, background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}>
            Aucun rapport (PDF) joint : « Télécharger le rapport final » ne contient que la page de garde.
            Déposez le rapport dans « Versions » pour obtenir le rapport fusionné.
          </div>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 }}>
          <div style={{ fontWeight: 700 }}>Signalétique</div>
          <div className="crud-actions">
            {rapport.statut === 'referencement' ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowReferencer(true)}>Référencer</button>
            ) : null}
            {/* V9 n° 2 : un seul PDF, page de garde du type choisi + rapport joint. */}
            {peutImprimer ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => void rapportBCApi.openFile(rapportBCApi.finalPdfPath(rapport.id), `Rapport-${(rapport.reference_rapport ?? rapport.numero).replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf`)}>
              Télécharger le rapport final
            </button> : null}
            {peutImprimer ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => void rapportBCApi.openFile(`/rapport-bc/${rapport.id}/page-garde`, `Page-de-garde-${(rapport.reference_rapport ?? rapport.numero).replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf`)}>
              Télécharger la page de garde
            </button> : null}
            {peutModifier ? <button type="button" className="btn btn-secondary btn-sm" onClick={openSignaletique}>Modifier la signalétique</button> : null}
          </div>
        </div>
        <div className="form-grid-2" style={{ fontSize: '0.85rem' }}>
          {signaletiqueRows.map(([label, val]) => (
            <div key={label}>
              <div style={{ fontSize: '0.72rem', color: '#6b7280', fontWeight: 600 }}>{label}</div>
              <div style={{ fontWeight: label === 'Référence rapport' ? 700 : 500 }}>{val || '—'}</div>
            </div>
          ))}
        </div>
      </div>

      {showReferencer ? <ReferencerRapportModal rapport={rapport} onClose={() => setShowReferencer(false)} /> : null}

      {showSignaletique && (
        <Modal title="Signalétique du rapport" size="wide" onClose={() => setShowSignaletique(false)}>
          <RapportSignaletiqueFields
            value={signaletique}
            onChange={setSignaletique}
            bonCommandeId={rapport.bon_commande_id}
            rapportId={rapport.id}
            fallbackClient={rapport.client?.name ?? null}
            fallbackChantier={rapport.chantier?.name ?? null}
          />
          {signaletiqueMut.isError && <p className="error">{(signaletiqueMut.error as Error).message}</p>}
          <div className="crud-actions modal-actions" style={{ marginTop: 20 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShowSignaletique(false)}>Annuler</button>
            <button type="button" className="btn btn-primary" disabled={signaletiqueMut.isPending} onClick={() => signaletiqueMut.mutate(signaletique)}>
              {signaletiqueMut.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </Modal>
      )}

      <div className="grid-2-responsive" style={{ gap: 20 }}>
        {/* Tâches associées */}
        <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontWeight: 700 }}>Tâches associées ({recap?.taches?.length ?? 0})</div>
            <button onClick={openTaches} style={{ fontSize: '0.78rem', padding: '4px 10px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}>
              Gérer
            </button>
          </div>
          {recap && recap.taches.length === 0 && <div style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Aucune tâche sélectionnée.</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {recap?.taches.map((t: RapportBCTask) => (
              <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.85rem', padding: '4px 0', borderBottom: '1px solid #f3f4f6' }}>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.libelle ?? `Tâche #${t.id}`}</span>
                <TaskStatutBadge statut={t.statut} />
                {(t.measurements_count ?? 0) > 0 && <button type="button" className="btn btn-secondary btn-sm" disabled={addMeasurementsPdfMut.isPending} onClick={() => addMeasurementsPdfMut.mutate(t.id)} title="Créer un PDF des mesures de cette tâche et l’ajouter aux versions du rapport">Ajouter les mesures PDF</button>}
              </div>
            ))}
          </div>
          {addMeasurementsPdfMut.isError && <p className="error">{(addMeasurementsPdfMut.error as Error).message}</p>}
          {recap && (
            <div style={{ marginTop: 12, fontSize: '0.78rem', color: '#6b7280', borderTop: '1px solid #e5e7eb', paddingTop: 8 }}>
              {Object.entries(recap.bc_statuts).map(([s, count]) => (
                <span key={s} style={{ marginRight: 10 }}>{s}: <b>{String(count)}</b></span>
              ))}
            </div>
          )}
        </div>

        {/* Versions */}
        <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Versions ({rapport.versions?.length ?? 0})</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
            {(rapport.versions ?? []).map((v: RapportBCVersion) => (
              <div key={v.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid #f3f4f6' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>v{v.version_number}{v.original_filename ? ` — ${v.original_filename}` : ''}</div>
                  <div style={{ fontSize: '0.72rem', color: '#9ca3af' }}>
                    {formatAppDate(v.created_at)}
                    {v.uploaded_by ? ` par ${v.uploaded_by.name}` : ''}
                    {v.file_size ? ` · ${Math.round(v.file_size / 1024)} Ko` : ''}
                  </div>
                  {v.upload_notes && <div style={{ fontSize: '0.72rem', color: '#6b7280', fontStyle: 'italic' }}>{v.upload_notes}</div>}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {v.has_file && (
                    <button
                      type="button"
                      title="Télécharger"
                      onClick={() => void rapportBCApi.openFile(`/rapport-bc/${rapportId}/versions/${v.id}/download`, v.original_filename ?? 'rapport.pdf')}
                      style={{ fontSize: '0.75rem', padding: '3px 8px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 5, color: '#2563eb', cursor: 'pointer' }}
                    >
                      ↓
                    </button>
                  )}
                  {canPublish && (
                    <button
                      onClick={() => { if (window.confirm('Supprimer cette version ?')) deleteVersionMut.mutate(v.id) }}
                      style={{ fontSize: '0.75rem', padding: '3px 8px', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 5, color: '#dc2626', cursor: 'pointer' }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {/* Upload */}
          <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 12 }}>
            <div style={{ fontWeight: 600, fontSize: '0.85rem', marginBottom: 6 }}>Uploader une version</div>
            <input
              type="text"
              placeholder="Note (optionnel)"
              value={uploadNotes}
              onChange={(e) => setUploadNotes(e.target.value)}
              style={{ width: '100%', padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, marginBottom: 8, boxSizing: 'border-box', fontSize: '0.85rem' }}
            />
            <input ref={fileRef} type="file" onChange={handleFileChange} style={{ display: 'none' }} />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploadMut.isPending}
              style={{ padding: '7px 14px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}
            >
              {uploadMut.isPending ? 'Envoi…' : '📎 Choisir un fichier'}
            </button>
          </div>
        </div>
      </div>

      {/* Section Activité / Suivis */}
      <div style={{ marginTop: 24, border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 14, fontSize: '0.95rem' }}>Activité</div>
        {/* Timeline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
          {suivis.length === 0 && (
            <div style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Aucune activité enregistrée.</div>
          )}
          {(suivis as RapportBCSuivi[]).slice().reverse().map((s) => (
            <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <div style={{
                width: 28, height: 28, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem',
                background: s.type === 'validation' ? '#fef3c7' : s.type === 'statut_change' ? '#ede9fe' : s.type === 'upload' ? '#e0f2fe' : '#f3f4f6',
                color: s.type === 'validation' ? '#b45309' : s.type === 'statut_change' ? '#7c3aed' : s.type === 'upload' ? '#0369a1' : '#6b7280',
              }}>
                {s.type === 'validation' ? '⟳' : s.type === 'statut_change' ? '↕' : s.type === 'upload' ? '↑' : '●'}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.85rem', color: '#111827' }}>{s.message}</div>
                <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginTop: 2 }}>
                  {s.user?.name ?? 'Système'} · {formatAppDate(s.created_at)}
                </div>
              </div>
            </div>
          ))}
        </div>
        {/* Ajouter une note */}
        <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 12 }}>
          <div style={{ fontWeight: 600, fontSize: '0.82rem', marginBottom: 6, color: '#374151' }}>Ajouter une note</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              placeholder="Saisir une note…"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && newNote.trim()) addSuiviMut.mutate(newNote.trim()) }}
              style={{ flex: 1, padding: '7px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: '0.85rem' }}
            />
            <button
              onClick={() => { if (newNote.trim()) addSuiviMut.mutate(newNote.trim()) }}
              disabled={!newNote.trim() || addSuiviMut.isPending}
              style={{ padding: '7px 14px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}
            >
              {addSuiviMut.isPending ? '…' : 'Ajouter'}
            </button>
          </div>
        </div>
      </div>

      {/* Modal impression PDF */}
      {showPrintModal && (
        <Modal title="Générer le PDF du rapport" onClose={() => { setShowPrintModal(false) }}>
          <div>
            {pdfTemplates.length === 0 ? (
              <div style={{ padding: '16px 0', color: '#6b7280', fontSize: '0.88rem' }}>
                <p>Aucun modèle PDF actif pour les rapports de mission.</p>
                <p style={{ marginTop: 8 }}>Créez-en un dans <strong>Configuration → Modèles PDF</strong> avec le type <code>rapport_bc</code>.</p>
              </div>
            ) : (
              <>
                <div style={{ marginBottom: 14 }}>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 6 }}>Modèle PDF</label>
                  <select
                    value={printTemplateId}
                    onChange={(e) => setPrintTemplateId(e.target.value ? Number(e.target.value) : '')}
                    style={{ width: '100%', padding: '9px 12px', border: '1px solid #d1d5db', borderRadius: 7, fontSize: '0.9rem' }}
                  >
                    {pdfTemplates.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}{t.is_default ? ' (défaut)' : ''}</option>
                    ))}
                  </select>
                  <div style={{ fontSize: '0.75rem', color: '#9ca3af', marginTop: 5 }}>
                    Le PDF inclut : infos du rapport, client, dossier, tâches associées, liste des fichiers déposés et activité.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {/* Aperçu en ligne */}
                  <button
                    disabled={printLoading || !printTemplateId}
                    onClick={async () => {
                      setPrintLoading(true)
                      try {
                        const { url } = await pdfApi.getPreviewLink('rapport_bc', rapportId, printTemplateId ? Number(printTemplateId) : undefined)
                        window.open(url, '_blank')
                      } finally { setPrintLoading(false) }
                    }}
                    style={{ padding: '8px 16px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 7, color: '#2563eb', fontWeight: 600, cursor: 'pointer', fontSize: '0.88rem' }}
                  >
                    {printLoading ? '…' : '👁 Aperçu'}
                  </button>
                  {/* Télécharger */}
                  <button
                    disabled={printLoading || !printTemplateId}
                    onClick={async () => {
                      setPrintLoading(true)
                      try {
                        const blob = await pdfApi.fetchGenerate('rapport_bc', rapportId, printTemplateId ? Number(printTemplateId) : undefined)
                        pdfApi.downloadBlob(blob, `rapport-${rapport.numero}.pdf`)
                      } finally { setPrintLoading(false) }
                    }}
                    style={{ padding: '8px 16px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 7, fontWeight: 700, cursor: 'pointer', fontSize: '0.88rem' }}
                  >
                    {printLoading ? 'Génération…' : '⬇ Télécharger PDF'}
                  </button>
                </div>
              </>
            )}

            <div style={{ marginTop: 18, textAlign: 'right' }}>
              <button
                onClick={() => setShowPrintModal(false)}
                className="btn btn-secondary"
              >
                Fermer
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal demande de validation */}
      {showValidationModal && (
        <Modal title="Demander la validation" onClose={() => { setShowValidationModal(false); setValidationMessage('') }}>
          <div>
            <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: '0 0 14px' }}>
              Le rapport passera en statut <strong>Préliminaire</strong> et sera soumis à la validation d'un administrateur.
            </p>
            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Message (optionnel)</label>
              <textarea
                value={validationMessage}
                onChange={(e) => setValidationMessage(e.target.value)}
                placeholder="Commentaire pour le validateur…"
                rows={3}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box', resize: 'vertical' }}
              />
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 16, justifyContent: 'flex-end' }}>
              <button
                onClick={() => { setShowValidationModal(false); setValidationMessage('') }}
                className="btn btn-secondary"
              >
                Annuler
              </button>
              <button
                onClick={() => requestValidationMut.mutate(validationMessage || undefined)}
                disabled={requestValidationMut.isPending}
                style={{ padding: '8px 20px', background: '#f59e0b', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontWeight: 700 }}
              >
                {requestValidationMut.isPending ? 'Envoi…' : 'Soumettre'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal sélection tâches */}
      {showTaches && (
        <Modal title="Sélectionner les tâches" onClose={() => { setShowTaches(false) }}>
          <div>
            <div style={{ overflowY: 'auto', flex: 1, maxHeight: 400 }}>
              {bcTaches.length === 0 && <div style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Aucune tâche terminée trouvée pour ce BC.</div>}
              {bcTaches.map((t: RapportBCTask) => (
                <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #f3f4f6', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={selectedTacheIds.includes(t.id)}
                    onChange={(e) => {
                      setSelectedTacheIds(prev =>
                        e.target.checked ? [...prev, t.id] : prev.filter(id => id !== t.id)
                      )
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 500 }}>{t.libelle ?? `Tâche #${t.id}`}</div>
                    <div style={{ fontSize: '0.72rem', color: '#9ca3af' }}>
                      {t.assigned_user?.name ?? '—'}
                      {t.completed_at ? ` · terminé ${formatAppDate(t.completed_at)}` : ''}
                    </div>
                  </div>
                  <TaskStatutBadge statut={t.statut} />
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={saveTaches} disabled={updateMut.isPending}
                style={{ padding: '7px 16px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}>
                {updateMut.isPending ? 'Sauvegarde…' : 'Valider'}
              </button>
              <button onClick={() => setShowTaches(false)} className="btn btn-secondary">Annuler</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
