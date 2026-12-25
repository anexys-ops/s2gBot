<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Échantillon compacté d'un essai Proctor (P1, P2…) : pesées saisies et grandeurs calculées. */
class ProctorEchantillon extends Model
{
    protected $table = 'proctor_echantillons';

    protected $fillable = ['proctor_pv_id', 'ordre', 'numero', 'mesures', 'masse_volumique_humide', 'masse_volumique_seche', 'teneur_eau'];

    protected function casts(): array
    {
        return ['mesures' => 'array', 'ordre' => 'integer', 'masse_volumique_humide' => 'float', 'masse_volumique_seche' => 'float', 'teneur_eau' => 'float'];
    }

    public function pv(): BelongsTo
    {
        return $this->belongsTo(ProctorPv::class, 'proctor_pv_id');
    }
}
