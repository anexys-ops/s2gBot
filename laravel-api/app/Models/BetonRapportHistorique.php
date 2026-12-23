<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Journal d'un rapport béton : changements de statut et corrections faites à chaque étape du circuit. */
class BetonRapportHistorique extends Model
{
    public $timestamps = false;

    protected $table = 'beton_rapport_historiques';

    protected $fillable = ['beton_pv_commentaire_id', 'user_id', 'action', 'de', 'vers', 'detail', 'created_at'];

    protected function casts(): array
    {
        return ['created_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
