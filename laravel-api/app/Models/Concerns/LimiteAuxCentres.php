<?php

namespace App\Models\Concerns;

use App\Support\CentreAccess;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Validation\ValidationException;

/**
 * Document rattaché à un centre (colonne lab_centre_group_id) : il n'est visible que des utilisateurs
 * affectés à ce centre, et ne peut être créé ou déplacé que dans un centre autorisé.
 */
trait LimiteAuxCentres
{
    public static function bootLimiteAuxCentres(): void
    {
        static::addGlobalScope('centres', function (Builder $query) {
            CentreAccess::appliquer($query, $query->getModel()->getTable().'.lab_centre_group_id');
        });

        static::saving(function ($model) {
            if ($model->isDirty('lab_centre_group_id') && ! CentreAccess::autorise($model->lab_centre_group_id !== null ? (int) $model->lab_centre_group_id : null)) {
                throw ValidationException::withMessages(['lab_centre_group_id' => 'Ce centre ne fait pas partie des centres qui vous sont affectés.']);
            }
        });
    }
}
