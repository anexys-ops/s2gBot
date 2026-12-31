<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class BonLivraison extends Model
{
    use \App\Models\Concerns\LimiteAuxCentres;

    use SoftDeletes;

    public const STATUT_BROUILLON = 'brouillon';

    public const STATUT_LIVRE = 'livre';

    public const STATUT_SIGNE = 'signe';

    /** Statuts d'attachement (module Facturation), indépendants du statut BL / stock. */
    public const ATT_EN_COURS = 'en_cours';

    public const ATT_ENVOYE = 'envoye';

    public const ATT_VALIDE = 'valide';

    public const ATT_CLOTURE = 'cloture';

    public const ATT_STATUTS = [self::ATT_EN_COURS, self::ATT_ENVOYE, self::ATT_VALIDE, self::ATT_CLOTURE];

    protected $table = 'bons_livraison';

    protected $fillable = [
        'numero',
        'bon_commande_id',
        'dossier_id',
        'lab_centre_group_id',
        'client_id',
        'contact_id',
        'statut',
        'attachement_statut',
        'agent_id',
        'date_livraison',
        'notes',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'date_livraison' => 'date',
        ];
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        $array = parent::toArray();
        if ($this->date_livraison !== null) {
            $array['date_livraison'] = $this->date_livraison->format('Y-m-d');
        }

        return $array;
    }

    public function centreGroup(): BelongsTo
    {
        return $this->belongsTo(LabCentreGroup::class, 'lab_centre_group_id');
    }

    public function bonCommande(): BelongsTo
    {
        return $this->belongsTo(BonCommande::class, 'bon_commande_id');
    }

    public function dossier(): BelongsTo
    {
        return $this->belongsTo(Dossier::class);
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function clientContact(): BelongsTo
    {
        return $this->belongsTo(ClientContact::class, 'contact_id');
    }

    public function createur(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function agent(): BelongsTo
    {
        return $this->belongsTo(User::class, 'agent_id');
    }

    public function invoices(): BelongsToMany
    {
        return $this->belongsToMany(Invoice::class, 'invoice_bon_livraison', 'bon_livraison_id', 'invoice_id')->withTimestamps();
    }

    public function historiques(): HasMany
    {
        return $this->hasMany(AttachementHistorique::class, 'bon_livraison_id');
    }

    public function lignes(): HasMany
    {
        return $this->hasMany(BonLivraisonLigne::class, 'bon_livraison_id');
    }

    public function rapportBcs(): BelongsToMany
    {
        return $this->belongsToMany(RapportBC::class, 'bon_livraison_rapport_bcs', 'bon_livraison_id', 'rapport_bc_id')
            ->withPivot('notes')
            ->withTimestamps();
    }
}
