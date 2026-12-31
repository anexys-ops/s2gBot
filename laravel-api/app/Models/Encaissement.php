<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Règlement reçu d'un client, réparti sur une ou plusieurs de ses factures (une ligne « reglements » par facture). */
class Encaissement extends Model
{
    public const MODES = ['effet' => 'Effet', 'virement' => 'Virement', 'cheque' => 'Chèque', 'espece' => 'Espèce', 'traite' => 'Traite'];

    protected $fillable = ['numero', 'client_id', 'date_reglement', 'date_echeance', 'reference', 'mode', 'banque', 'rib', 'beneficiaire', 'montant', 'notes', 'created_by'];

    protected function casts(): array
    {
        return ['date_reglement' => 'date:Y-m-d', 'date_echeance' => 'date:Y-m-d', 'montant' => 'float'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function affectations(): HasMany
    {
        return $this->hasMany(Reglement::class, 'encaissement_id');
    }
}
