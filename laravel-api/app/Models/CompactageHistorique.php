<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Journal d'un rapport de compactage : changements de statut du circuit. */
class CompactageHistorique extends Model
{
    public $timestamps = false;

    protected $table = 'compactage_historiques';

    protected $fillable = ['compactage_pv_id', 'user_id', 'action', 'de', 'vers', 'detail', 'created_at'];

    protected function casts(): array
    {
        return ['created_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
