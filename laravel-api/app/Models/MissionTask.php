<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class MissionTask extends Model
{
    use SoftDeletes;

    const STATUT_TODO        = 'todo';
    const STATUT_IN_PROGRESS = 'in_progress';
    const STATUT_PAUSED      = 'paused';
    const STATUT_FROZEN      = 'frozen';
    const STATUT_RESCHEDULED = 'rescheduled';
    const STATUT_DONE        = 'done';
    const STATUT_VALIDATED   = 'validated';
    const STATUT_REJECTED    = 'rejected';

    /** @return list<string> */
    public static function statuts(): array
    {
        return [
            self::STATUT_TODO,
            self::STATUT_IN_PROGRESS,
            self::STATUT_PAUSED,
            self::STATUT_FROZEN,
            self::STATUT_RESCHEDULED,
            self::STATUT_DONE,
            self::STATUT_VALIDATED,
            self::STATUT_REJECTED,
        ];
    }

    protected $fillable = [
        'unique_number',
        'ordre_mission_ligne_id',
        'assigned_user_id',
        'statut',
        'planned_date',
        'due_date',
        'started_at',
        'completed_at',
        'validated_at',
        'validated_by',
        'notes',
        'cancellation_reason',
        'pv_numbers',
        'sample_natures',
        'lab_reference',
        'quantity_unit',
        'quantity_count',
        'reception_generated_at',
        'is_conform',
        'no_fold_required',
    ];

    protected $casts = [
        'planned_date'   => 'date',
        'due_date'       => 'date',
        'started_at'     => 'datetime',
        'completed_at'   => 'datetime',
        'validated_at'   => 'datetime',
        'pv_numbers'      => 'array',
        'sample_natures'  => 'array',
        'quantity_count'  => 'integer',
        'reception_generated_at' => 'datetime',
        'is_conform'     => 'boolean',
        'no_fold_required' => 'boolean',
    ];

    /** Prélèvements (FOLD) rattachés à cette tâche labo pour travailler dessus. */
    /** Échantillons (FOLD) produits par cette mission terrain (samples.task_id). */
    public function ownSamples(): HasMany
    {
        return $this->hasMany(Sample::class, 'task_id');
    }

    public function samples(): BelongsToMany
    {
        return $this->belongsToMany(Sample::class, 'mission_task_samples')
            ->withPivot('forced')
            ->withTimestamps();
    }

    protected static function booted(): void
    {
        static::creating(function (self $model) {
            if (!$model->unique_number) {
                $model->unique_number = Sequence::next('TSK');
            }
        });

        // Remarque V9 n° 1 : le PV et la réf. labo suivent jusqu'à la tâche « Rapport » de l'opération.
        // Tâche rejetée, réactivée ou supprimée : ses PV / réf. labo sortent (ou reviennent) dans la tâche Rapport.
        static::deleted(function (self $model) {
            try {
                if (! \App\Services\OperationChainService::isRapportTask($model) && (! empty($model->pv_numbers) || $model->lab_reference)) {
                    app(\App\Services\RapportTaskSyncService::class)->afterTaskChanged($model);
                }
            } catch (\Throwable $e) {
                report($e);
            }
        });

        static::saved(function (self $model) {
            $statutToggled = $model->wasChanged('statut')
                && in_array(self::STATUT_REJECTED, [$model->statut, $model->getOriginal('statut')], true)
                && (! empty($model->pv_numbers) || $model->lab_reference);
            if (! $statutToggled && ! $model->wasChanged(['pv_numbers', 'lab_reference']) && ! $model->wasRecentlyCreated) {
                return;
            }
            try {
                $sync = app(\App\Services\RapportTaskSyncService::class);
                if (! \App\Services\OperationChainService::isRapportTask($model)) {
                    // Ajout, correction ou suppression d'un PV / d'une réf. labo : la tâche Rapport suit.
                    if (! $model->wasRecentlyCreated || ! empty($model->pv_numbers) || $model->lab_reference) {
                        $sync->afterTaskChanged($model);
                    }
                } elseif ($model->wasRecentlyCreated) {
                    $sync->syncRapportTask($model);
                }
            } catch (\Throwable $e) {
                report($e);
            }
        });
    }

    public function ordreMissionLigne(): BelongsTo
    {
        return $this->belongsTo(OrdreMissionLigne::class, 'ordre_mission_ligne_id');
    }

    public function assignedUser(): BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class, 'assigned_user_id');
    }

    public function validatedBy(): BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class, 'validated_by');
    }

    public function measures(): HasMany
    {
        return $this->hasMany(TaskMeasure::class, 'mission_task_id');
    }

    public function result(): HasOne
    {
        return $this->hasOne(TaskResult::class, 'mission_task_id');
    }

    public function planningHumans(): HasMany
    {
        return $this->hasMany(PlanningHuman::class, 'mission_task_id');
    }

    public function planningEquipments(): HasMany
    {
        return $this->hasMany(PlanningEquipment::class, 'mission_task_id');
    }

    public function testForms(): HasMany
    {
        return $this->hasMany(TaskTestForm::class);
    }

    /**
     * Recalcule is_conform à partir des mesures enregistrées.
     */
    public function recomputeConformity(): void
    {
        $measures = $this->measures()->whereNotNull('is_conform')->get();
        if ($measures->isEmpty()) {
            $this->is_conform = null;
        } else {
            $this->is_conform = $measures->every(fn ($m) => $m->is_conform === true);
        }
        $this->saveQuietly();
    }
}
