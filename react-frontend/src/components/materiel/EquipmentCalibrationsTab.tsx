import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { equipmentsApi, type CalibrationRow } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'
import StatusBadge, { calibrationResultBadgeProps } from '../ds/StatusBadge'

const RESULTS: CalibrationRow['result'][] = ['ok', 'ok_with_reserve', 'failed']

type Draft = {
  id: number | null
  planId: string
  calibration_date: string
  next_due_date: string
  provider: string
  result: CalibrationRow['result']
  certificate_path: string
  notes: string
}

const emptyDraft = (): Draft => ({
  id: null,
  planId: '',
  calibration_date: new Date().toISOString().slice(0, 10),
  next_due_date: '',
  provider: '',
  result: 'ok',
  certificate_path: '',
  notes: '',
})

/**
 * Étalonnages / vérifications d'un équipement : historique pour tous les lecteurs,
 * saisie, correction et suppression pour l'admin (CalibrationController).
 * Rattachée à un plan de maintenance, la saisie met aussi à jour sa prochaine échéance.
 */
export default function EquipmentCalibrationsTab({ equipmentId, isAdmin }: { equipmentId: number; isAdmin: boolean }) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)

  const calibrations = useQuery({
    queryKey: ['equipment-calibrations', equipmentId],
    queryFn: () => equipmentsApi.listCalibrations(equipmentId),
  })
  const plans = useQuery({
    queryKey: ['equipment-maintenance-plans', equipmentId],
    queryFn: () => equipmentsApi.listMaintenancePlans(equipmentId),
    enabled: isAdmin,
  })

  const refresh = () => {
    setDraft(null)
    setError(null)
    void qc.invalidateQueries({ queryKey: ['equipment-calibrations', equipmentId] })
    void qc.invalidateQueries({ queryKey: ['equipment-maintenance-plans', equipmentId] })
    void qc.invalidateQueries({ queryKey: ['equipment', equipmentId] })
  }

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      const common = {
        provider: d.provider.trim() || null,
        notes: d.notes.trim() || null,
        result: d.result,
      }
      if (d.id) {
        return equipmentsApi.updateCalibration(equipmentId, d.id, {
          ...common,
          calibration_date: d.calibration_date,
          next_due_date: d.next_due_date || null,
          certificate_path: d.certificate_path.trim() || null,
        })
      }
      if (d.planId) {
        const res = await equipmentsApi.recordMaintenancePlan(equipmentId, Number(d.planId), {
          ...common,
          performed_at: d.calibration_date,
          next_due_at: d.next_due_date || null,
        })
        if (d.certificate_path.trim()) {
          await equipmentsApi.updateCalibration(equipmentId, res.calibration.id, { certificate_path: d.certificate_path.trim() })
        }
        return res.calibration
      }
      return equipmentsApi.createCalibration(equipmentId, {
        ...common,
        calibration_date: d.calibration_date,
        next_due_date: d.next_due_date || null,
        certificate_path: d.certificate_path.trim() || null,
      })
    },
    onSuccess: refresh,
    onError: (e) => setError((e as Error).message),
  })
  const remove = useMutation({
    mutationFn: (id: number) => equipmentsApi.deleteCalibration(equipmentId, id),
    onSuccess: refresh,
    onError: (e) => setError((e as Error).message),
  })

  const rows = [...(calibrations.data ?? [])].sort((a, b) => String(b.calibration_date).localeCompare(String(a.calibration_date)))
  const activePlans = (plans.data ?? []).filter((p) => p.active)

  return (
    <section className="card card--flush" aria-label="Étalonnages et vérifications">
      <div className="card-section__header">
        <div className="card-section__heading">
          <h2 className="card-section__title">Étalonnages et vérifications</h2>
          <span className="card-section__meta">{rows.length} intervention{rows.length > 1 ? 's' : ''}</span>
        </div>
        {isAdmin && !draft ? (
          <div className="card-section__actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setDraft(emptyDraft())}>
              + Enregistrer un étalonnage
            </button>
          </div>
        ) : null}
      </div>

      {draft ? (
        <form
          className="equipment-calibration-form"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate(draft)
          }}
        >
          {!draft.id && activePlans.length > 0 ? (
            <label>Plan de maintenance (facultatif)
              <select value={draft.planId} onChange={(e) => setDraft({ ...draft, planId: e.target.value })}>
                <option value="">Intervention ponctuelle</option>
                {activePlans.map((p) => (
                  <option key={p.id} value={p.id}>{p.label} — échéance {formatAppDate(p.next_due_at)}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label>Date de l’intervention
            <input type="date" required value={draft.calibration_date} onChange={(e) => setDraft({ ...draft, calibration_date: e.target.value })} />
          </label>
          <label>Prochaine échéance
            <input type="date" min={draft.calibration_date} value={draft.next_due_date} onChange={(e) => setDraft({ ...draft, next_due_date: e.target.value })} />
          </label>
          <label>Résultat
            <select value={draft.result} onChange={(e) => setDraft({ ...draft, result: e.target.value as CalibrationRow['result'] })}>
              {RESULTS.map((value) => <option key={value} value={value}>{calibrationResultBadgeProps(value).label}</option>)}
            </select>
          </label>
          <label>Prestataire
            <input value={draft.provider} maxLength={255} onChange={(e) => setDraft({ ...draft, provider: e.target.value })} />
          </label>
          <label>N° / référence du certificat
            <input value={draft.certificate_path} maxLength={512} onChange={(e) => setDraft({ ...draft, certificate_path: e.target.value })} />
          </label>
          <label className="equipment-calibration-form__wide">Notes
            <textarea rows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
          </label>
          <div className="equipment-calibration-form__wide crud-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={save.isPending}>
              {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={save.isPending} onClick={() => setDraft(null)}>Annuler</button>
          </div>
        </form>
      ) : null}
      {error ? <p className="error card-section__body">{error}</p> : null}

      {calibrations.isLoading ? <p className="text-muted card-section__body">Chargement…</p> : null}
      {!calibrations.isLoading && rows.length === 0 ? (
        <p className="text-muted card-section__body">Aucun étalonnage enregistré pour cet équipement.</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Résultat</th>
              <th>Prochaine échéance</th>
              <th>Prestataire</th>
              <th>Certificat</th>
              <th>Notes</th>
              {isAdmin ? <th className="data-table__actions">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td>{formatAppDate(c.calibration_date)}</td>
                <td>
                  <StatusBadge variant={calibrationResultBadgeProps(c.result).variant} size="sm">
                    {calibrationResultBadgeProps(c.result).label}
                  </StatusBadge>
                </td>
                <td>{c.next_due_date ? formatAppDate(c.next_due_date) : '—'}</td>
                <td>{c.provider || '—'}</td>
                <td>{c.certificate_path || '—'}</td>
                <td>{c.notes || '—'}</td>
                {isAdmin ? (
                  <td className="data-table__actions">
                    <div className="crud-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setDraft({
                          id: c.id,
                          planId: '',
                          calibration_date: String(c.calibration_date).slice(0, 10),
                          next_due_date: c.next_due_date ? String(c.next_due_date).slice(0, 10) : '',
                          provider: c.provider ?? '',
                          result: c.result,
                          certificate_path: c.certificate_path ?? '',
                          notes: c.notes ?? '',
                        })}
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm btn-danger-outline"
                        disabled={remove.isPending}
                        onClick={() => {
                          if (window.confirm(`Supprimer l’étalonnage du ${formatAppDate(c.calibration_date)} ?`)) remove.mutate(c.id)
                        }}
                      >
                        Supprimer
                      </button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      ) : null}
    </section>
  )
}
