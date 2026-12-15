/**
 * Réception Laboratoire — échantillons FOLD (réception, étiquettes QR / code-barres).
 * La liste « Produits attendus » a été retirée (remarque V9 n° 6) ; les compteurs restent en tête.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  labReceptionApi,
  samplesReceptionApi,
  type ReceptionSample,
  type SampleLabelData,
  type SampleStatusLog,
  type SampleStatusStats,
} from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import ListTableToolbar from '../../components/ListTableToolbar'
import { STATUS_VARIANT_COLORS } from '../../lib/statusVariantColors'
import Modal from '../../components/Modal'
import StatusBadge, { SAMPLE_STATUT_KEYS, sampleStatutBadgeProps } from '../../components/ds/StatusBadge'
import SampleReceptionModal, { type ReceptionMode } from '../../components/labo/SampleReceptionModal'
import SampleEditModal from '../../components/labo/SampleEditModal'
import SampleLabelPrint, { type LabelFormat } from '../../components/labo/SampleLabelPrint'
import { parseSampleQrContent } from '../../lib/sampleQr'

/** Onglets de statut : libellés et couleurs issus de sampleStatutBadgeProps (mêmes que les badges). */
const STATUS_TABS: { key: string; label: string; color: string; bg: string }[] = SAMPLE_STATUT_KEYS.map((key) => {
  const st = sampleStatutBadgeProps(key)
  return { key, label: st.label, ...STATUS_VARIANT_COLORS[st.variant ?? 'neutral'] }
})

function statusTabInfo(key: string) {
  return STATUS_TABS.find((t) => t.key === key) ?? { key, label: key, ...STATUS_VARIANT_COLORS.neutral }
}

const CHANGEABLE_STATUSES = ['imprime', 'stocke', 'perdu', 'archive']
/** Cibles acceptées par POST samples/{id}/change-status (SampleReceptionController::changeStatus). */
const STATUS_CHANGE_TARGETS = ['imprime', 'en_essai', 'termine', 'stocke', 'perdu', 'archive']

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

export default function LaboReceptionPage() {
  const qc = useQueryClient()
  const [foldSearch, setFoldSearch] = useState('')
  const [selectedTab, setSelectedTab] = useState('en_transit')
  const [receptionMode, setReceptionMode] = useState<ReceptionMode | null>(null)
  const [labelData, setLabelData] = useState<SampleLabelData | null>(null)
  const [labelQueue, setLabelQueue] = useState<SampleLabelData[]>([])
  const [labelIndex, setLabelIndex] = useState(0)
  const [labelFormat, setLabelFormat] = useState<LabelFormat>('etiquette')
  const [editSample, setEditSample] = useState<ReceptionSample | null>(null)
  const [historyTarget, setHistoryTarget] = useState<ReceptionSample | null>(null)
  const [showChangeStatus, setShowChangeStatus] = useState<ReceptionSample | null>(null)

  const { data: attendusRes } = useQuery({
    queryKey: ['lab-reception', 'attendus'],
    queryFn: () => labReceptionApi.attendus({}),
    staleTime: 30_000,
  })

  const { data: sampleStats } = useQuery<SampleStatusStats>({
    queryKey: ['lab-reception', 'sample-stats'],
    queryFn: () => samplesReceptionApi.stats(),
    staleTime: 20_000,
  })

  const { data: tabSamplesRes, isLoading: loadingTabSamples } = useQuery({
    queryKey: ['lab-reception', 'samples', selectedTab, foldSearch],
    queryFn: () =>
      samplesReceptionApi.list({ status: selectedTab, fold: foldSearch || undefined, per_page: 100 }),
    staleTime: 15_000,
  })

  const deleteMut = useMutation({
    mutationFn: (id: number) => samplesReceptionApi.delete(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lab-reception'] })
    },
  })

  const changeStatusMut = useMutation({
    mutationFn: ({ id, status, notes }: { id: number; status: string; notes?: string }) =>
      samplesReceptionApi.changeStatus(id, status, notes),
    onSuccess: () => {
      setShowChangeStatus(null)
      void qc.invalidateQueries({ queryKey: ['lab-reception'] })
    },
  })

  const stats = attendusRes?.stats
  const tabSamples = tabSamplesRes?.data ?? []


  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['lab-reception'] })
  }

  const openLabel = async (sampleId: number) => {
    const data = await samplesReceptionApi.labelData(sampleId)
    setLabelQueue([data])
    setLabelIndex(0)
    setLabelData(data)
  }

  const openLabelBatch = async (sampleIds: number[]) => {
    const labels = await Promise.all(sampleIds.map((id) => samplesReceptionApi.labelData(id)))
    setLabelQueue(labels)
    setLabelIndex(0)
    setLabelData(labels[0] ?? null)
  }

  const handleReceptionSuccess = async (samples: ReceptionSample[]) => {
    setReceptionMode(null)
    invalidateAll()
    try {
      await openLabelBatch(samples.map((s) => s.id))
    } catch {
      // étiquettes optionnelles
    }
  }

  const closeLabels = () => {
    setLabelData(null)
    setLabelQueue([])
    setLabelIndex(0)
  }

  return (
    <ModuleEntityShell
      breadcrumbs={[
        { label: 'Accueil', to: '/' },
        { label: 'Laboratoire', to: '/labo' },
        { label: 'Réception' },
      ]}
      moduleBarLabel="Laboratoire — Réception"
      title="Réception Laboratoire"
      subtitle="Étiquettes préparées par les tâches technicien et réceptions attendues"
    >
      <p className="text-muted" style={{ marginBottom: '1.25rem', maxWidth: 720, lineHeight: 1.5 }}>
        Les tâches technicien alimentent automatiquement les étiquettes en attente. Réceptionnez ensuite les
        échantillons depuis la tâche ou la ligne du bon de commande.
        Chaque réception génère un numéro FOLD, un numéro transco (code-barres) et une étiquette QR (A6 ou A5).
      </p>

      {stats && (
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
          {[
            { label: 'Produits en attente', value: stats.produits_en_attente, ...STATUS_VARIANT_COLORS.warning },
            { label: 'Essais attendus', value: stats.essais_attendus, ...STATUS_VARIANT_COLORS.info },
            { label: 'Essais reçus', value: stats.essais_recus, ...STATUS_VARIANT_COLORS.success },
            { label: 'En transit', value: stats.essais_en_transit, ...STATUS_VARIANT_COLORS.primary },
          ].map(({ label, value, color, bg }) => (
            <div key={label} style={{ flex: '1 1 140px', padding: '0.75rem 1rem', borderRadius: 8, background: bg }}>
              <div style={{ fontWeight: 700, color, fontSize: '1.4rem' }}>{value}</div>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color }}>{label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Remarque V9 n° 6 : la liste « Produits attendus » est retirée ; la réception se fait
          depuis la vue d'ensemble des échantillons FOLD ci-dessous. */}

      {/* ── Stat cards par statut ── */}
      {sampleStats && (
        <div style={{ marginTop: '1.5rem', marginBottom: '0.5rem' }}>
          <h2 className="card__title">Vue d'ensemble des échantillons FOLD</h2>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
            {STATUS_TABS.map(({ key, label, color, bg }) => {
              const count = (sampleStats as Record<string, number>)[key] ?? 0
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedTab(key)}
                  style={{
                    flex: '1 1 120px',
                    padding: '0.6rem 0.75rem',
                    borderRadius: 8,
                    background: selectedTab === key ? color : bg,
                    color: selectedTab === key ? '#fff' : color,
                    border: `2px solid ${color}`,
                    cursor: 'pointer',
                    fontWeight: 600,
                    textAlign: 'left',
                    lineHeight: 1.3,
                  }}
                >
                  <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{count}</div>
                  <div style={{ fontSize: '0.78rem' }}>{label}</div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Recherche FOLD / transco (l'onglet de statut se choisit avec les cartes ci-dessus) ── */}
      <ListTableToolbar
        searchValue={foldSearch}
        onSearchChange={(v) => {
          // Scan d'un QR complet (JSON ou s2g:sample:…) : on garde seulement le code FOLD / transco.
          const t = v.trim()
          const parsed = t.startsWith('{') || /^s2g:sample:/i.test(t) ? parseSampleQrContent(t) : null
          setFoldSearch(parsed ?? v)
        }}
        searchPlaceholder="Scan FOLD / transco / QR…"
        statusValue={selectedTab}
        onStatusChange={(v) => setSelectedTab(v || 'en_transit')}
        statusOptions={STATUS_TABS.map(({ key, label }) => ({
          value: key,
          label: sampleStats ? `${label} (${(sampleStats as Record<string, number>)[key] ?? 0})` : label,
        }))}
      />

      {/* ── Tableau des échantillons de l'onglet sélectionné ── */}
      {loadingTabSamples && <p>Chargement…</p>}
      {!loadingTabSamples && (
        <div className="card card--flush">
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  <th className="data-table__code">FOLD</th>
                  <th className="data-table__code">Transco</th>
                  <th className="data-table__code">Réf. labo</th>
                  <th>Produit / Essai</th>
                  <th>Dossier</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Date / Statut</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tabSamples.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ padding: '1.5rem', textAlign: 'center', color: '#6b7280' }}>
                      Aucun échantillon avec ce statut.
                    </td>
                  </tr>
                )}
                {tabSamples.map((sample) => {
                  const tab = statusTabInfo(sample.status)
                  return (
                    <tr key={sample.id}>
                      <td className="data-table__code" style={{ fontWeight: 600, fontFamily: 'monospace' }}>
                        {sample.fold_number ?? '—'}
                      </td>
                      <td className="data-table__code" style={{ fontFamily: 'monospace' }}>
                        {sample.transco_number ?? '—'}
                      </td>
                      <td className="data-table__code" style={{ fontFamily: 'monospace' }}>
                        {Array.from(new Set((sample.lab_tasks ?? sample.labTasks ?? []).map((t) => t.lab_reference).filter(Boolean))).join(', ') || '—'}
                      </td>
                      <td>
                        <div>{sample.product?.libelle ?? sample.bon_commande_ligne?.libelle ?? '—'}</div>
                        {sample.product?.code && (
                          <div style={{ fontSize: '0.78rem', color: '#6b7280' }}>[{sample.product.code}]</div>
                        )}
                        {sample.task && (
                          <div style={{ fontSize: '0.78rem', marginTop: 2 }}>
                            Tâche :{' '}
                            <Link to={`/terrain/taches?task=${sample.task.id}`} className="link-inline">
                              {sample.task.unique_number ?? `Tâche ${sample.task.id}`}
                            </Link>
                          </div>
                        )}
                        {sample.task?.pv_numbers?.length ? (
                          <div style={{ fontSize: '0.78rem', color: '#6b7280' }}>
                            PV : {sample.task.pv_numbers.join(', ')}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ fontSize: '0.85rem' }}>
                        {sample.dossier?.reference ?? '—'}
                        {sample.collected_by?.name && (
                          <div style={{ fontSize: '0.78rem', color: '#6b7280' }}>{sample.collected_by.name}</div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                        <div>{formatDateTime(sample.received_at ?? sample.collected_at)}</div>
                        <div style={{ marginTop: 2 }}>
                          <StatusBadge variant={sampleStatutBadgeProps(sample.status).variant} size="sm">{tab.label}</StatusBadge>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                          {selectedTab === 'en_transit' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => setReceptionMode({ kind: 'transit', sample })}
                            >
                              Réceptionner
                            </button>
                          )}
                          {selectedTab === 'receptionne' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setEditSample(sample)}
                              >
                                Modifier
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => void openLabel(sample.id)}
                              >
                                Étiquette
                              </button>
                            </>
                          )}
                          {CHANGEABLE_STATUSES.some((s) => s !== sample.status) && sample.status !== 'en_transit' && sample.status !== 'annule' && sample.status !== 'rejete' && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setShowChangeStatus(sample)}
                            >
                              Statut
                            </button>
                          )}
                          {sample.transco_number && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => void openLabel(sample.id)}
                            >
                              Étiquette
                            </button>
                          )}
                          {sample.photo_path && (
                            <a
                              href={samplesReceptionApi.photoUrl(sample.id)}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-secondary btn-sm"
                            >
                              Photo
                            </a>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setHistoryTarget(sample)}
                          >
                            Historique
                          </button>
                          {(selectedTab === 'en_transit' || selectedTab === 'receptionne') && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={deleteMut.isPending}
                              onClick={() => {
                                if (window.confirm(`Supprimer l'échantillon ${sample.fold_number} ?`)) {
                                  deleteMut.mutate(sample.id)
                                }
                              }}
                            >
                              Suppr.
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {receptionMode && (
        <SampleReceptionModal
          mode={receptionMode}
          onClose={() => setReceptionMode(null)}
          onSuccess={(samples) => void handleReceptionSuccess(samples)}
        />
      )}

      {historyTarget && (
        <SampleHistoryModal sample={historyTarget} onClose={() => setHistoryTarget(null)} />
      )}

      {showChangeStatus && (
        <ChangeStatusModal
          sample={showChangeStatus}
          onClose={() => setShowChangeStatus(null)}
          onConfirm={(status, notes) => changeStatusMut.mutate({ id: showChangeStatus.id, status, notes })}
          isPending={changeStatusMut.isPending}
        />
      )}

      {editSample && (
        <SampleEditModal
          sample={editSample}
          onClose={() => setEditSample(null)}
          onSaved={() => {
            setEditSample(null)
            invalidateAll()
          }}
          onDeleted={() => {
            setEditSample(null)
            invalidateAll()
          }}
          onPrintLabel={(id) => void openLabel(id)}
        />
      )}

      {labelData && (
        <SampleLabelPrint
          label={labelData}
          format={labelFormat}
          onFormatChange={setLabelFormat}
          onClose={closeLabels}
          batchIndex={labelIndex}
          batchTotal={labelQueue.length}
          onBatchPrev={
            labelIndex > 0
              ? () => {
                  const next = labelIndex - 1
                  setLabelIndex(next)
                  setLabelData(labelQueue[next] ?? null)
                }
              : undefined
          }
          onBatchNext={
            labelIndex < labelQueue.length - 1
              ? () => {
                  const next = labelIndex + 1
                  setLabelIndex(next)
                  setLabelData(labelQueue[next] ?? null)
                }
              : undefined
          }
        />
      )}
    </ModuleEntityShell>
  )
}

function SampleHistoryModal({ sample, onClose }: { sample: ReceptionSample; onClose: () => void }) {
  const { data, isLoading } = useQuery<{ data: SampleStatusLog[] }>({
    queryKey: ['sample-history', sample.id],
    queryFn: () => samplesReceptionApi.history(sample.id),
  })

  const logs = data?.data ?? []

  return (
    <Modal title={`Historique — ${sample.fold_number}`} onClose={onClose}>
      {sample.transco_number && <div className="text-muted" style={{ marginBottom: '0.75rem' }}>Transco : {sample.transco_number}</div>}
      {isLoading && <p>Chargement…</p>}
      {!isLoading && logs.length === 0 && (
        <p className="text-muted">Aucun historique disponible pour cet échantillon.</p>
      )}
      {logs.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {logs.map((log) => {
            const toTab = statusTabInfo(log.status_to)
            const to = sampleStatutBadgeProps(log.status_to, toTab.label)
            const from = log.status_from ? sampleStatutBadgeProps(log.status_from, statusTabInfo(log.status_from).label) : null
            return (
              <div key={log.id} style={{ padding: '0.6rem 0.75rem', borderRadius: 6, background: '#f9fafb', borderLeft: '3px solid var(--color-border, #dbe3eb)' }}>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  {from && (
                    <>
                      <StatusBadge variant={from.variant} size="sm">{from.label}</StatusBadge>
                      <span aria-hidden>→</span>
                    </>
                  )}
                  <StatusBadge variant={to.variant} size="sm">{to.label}</StatusBadge>
                  <span className="text-muted" style={{ marginLeft: 'auto', fontSize: '0.78rem' }}>{formatDateTime(log.created_at)}</span>
                </div>
                {log.user && <div className="text-muted" style={{ fontSize: '0.78rem', marginTop: 2 }}>par {log.user.name}</div>}
                {log.notes && <div style={{ fontSize: '0.82rem', marginTop: 4, fontStyle: 'italic' }}>{log.notes}</div>}
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

function ChangeStatusModal({
  sample,
  onClose,
  onConfirm,
  isPending,
}: {
  sample: ReceptionSample
  onClose: () => void
  onConfirm: (status: string, notes?: string) => void
  isPending: boolean
}) {
  const [newStatus, setNewStatus] = useState(
    STATUS_CHANGE_TARGETS.find((key) => key !== sample.status && STATUS_TABS.some((t) => t.key === key)) ?? '',
  )
  const [notes, setNotes] = useState('')

  return (
    <Modal title={`Changer le statut — ${sample.fold_number}`} onClose={onClose}>
      <div style={{ marginBottom: '0.75rem' }}>
        <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Nouveau statut</label>
        <select value={newStatus} onChange={(e) => setNewStatus(e.target.value)} style={{ width: '100%' }}>
          {/* Statuts acceptés par l'API (changeStatus) ; rejet et annulation passent par leurs actions dédiées. */}
          {STATUS_TABS.filter((t) => STATUS_CHANGE_TARGETS.includes(t.key) && t.key !== sample.status).map((t) => (
            <option key={t.key} value={t.key}>{t.label}</option>
          ))}
        </select>
      </div>
      <div style={{ marginBottom: '1rem' }}>
        <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Note (optionnel)</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          style={{ width: '100%' }}
          placeholder="Raison du changement de statut…"
        />
      </div>
      <div className="crud-actions modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>Annuler</button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={isPending}
          onClick={() => onConfirm(newStatus, notes.trim() || undefined)}
        >
          {isPending ? 'En cours…' : 'Confirmer'}
        </button>
      </div>
    </Modal>
  )
}
