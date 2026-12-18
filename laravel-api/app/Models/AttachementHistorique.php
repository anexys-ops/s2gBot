<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AttachementHistorique extends Model
{
    public const UPDATED_AT = null;

    protected $table = 'attachement_historiques';

    protected $fillable = ['bon_livraison_id', 'user_id', 'action', 'description', 'commentaire', 'details'];

    protected function casts(): array
    {
        return ['details' => 'array', 'created_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
