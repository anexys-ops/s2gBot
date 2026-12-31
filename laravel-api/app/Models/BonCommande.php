<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class BonCommande extends Model
{
    use \App\Models\Concerns\LimiteAuxCentres;

    use SoftDeletes;

    public const STATUT_BROUILLON = 'brouillon';

    public const STATUT_CONFIRME = 'confirme';

    public const STATUT_EN_COURS = 'en_cours';

    public const STATUT_LIVRE = 'livre';

    public const STATUT_ANNULE = 'annule';

    protected $table = 'bons_commande';

    protected $fillable = [
        'numero',
        'quote_id',
        'dossier_id',
        'lab_centre_group_id',
        'client_id',
        'contact_id',
        'statut',
        'bc_client_en_attente',
        'reference_bc_client',
        'bc_client_recu_le',
        'date_commande',
        'date_livraison_prevue',
        'montant_ht',
        'montant_ttc',
        'tva_rate',
        'notes',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'bc_client_en_attente' => 'boolean',
            'bc_client_recu_le' => 'date',
            'date_commande' => 'date',
            'date_livraison_prevue' => 'date',
        ];
    }

    public function dossier(): BelongsTo
    {
        return $this->belongsTo(Dossier::class);
    }

    public function centreGroup(): BelongsTo
    {
        return $this->belongsTo(LabCentreGroup::class, 'lab_centre_group_id');
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function clientContact(): BelongsTo
    {
        return $this->belongsTo(ClientContact::class, 'contact_id');
    }

    public function quote(): BelongsTo
    {
        return $this->belongsTo(Quote::class);
    }

    public function createur(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function lignes(): HasMany
    {
        return $this->hasMany(BonCommandeLigne::class, 'bon_commande_id');
    }

    public function ordresMission(): HasMany
    {
        return $this->hasMany(OrdreMission::class, 'bon_commande_id');
    }

    public function rapportBCs(): HasMany
    {
        return $this->hasMany(RapportBC::class, 'bon_commande_id');
    }

    public function bonsLivraison(): HasMany
    {
        return $this->hasMany(BonLivraison::class, 'bon_commande_id');
    }

    public function invoices(): BelongsToMany
    {
        return $this->belongsToMany(Invoice::class, 'invoice_bon_commande')->withTimestamps();
    }

    public function attachments(): MorphMany
    {
        return $this->morphMany(Attachment::class, 'attachable');
    }

    /** BC planifiables sur le terrain (brouillon inclus, hors annulés). */
    public function scopePlanifiable(Builder $query): Builder
    {
        return $query->whereIn('statut', [
            self::STATUT_BROUILLON,
            self::STATUT_CONFIRME,
            self::STATUT_EN_COURS,
            self::STATUT_LIVRE,
        ]);
    }
}
