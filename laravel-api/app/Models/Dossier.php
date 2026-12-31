<?php

namespace App\Models;

use App\Models\Site;
use App\Services\DocumentSequenceService;
use App\Support\ClientFilialeResolver;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Dossier extends Model
{
    use \App\Models\Concerns\LimiteAuxCentres;

    use SoftDeletes;

    public const STATUT_BROUILLON = 'brouillon';

    public const STATUT_EN_COURS = 'en_cours';

    public const STATUT_PLANIFIE = 'planifie';

    public const STATUT_TERRAIN = 'terrain';

    public const STATUT_EXPERTISE = 'expertise';

    public const STATUT_CLOTURE = 'cloture';

    public const STATUT_ARCHIVE = 'archive';

    /**
     * @return list<string>
     */
    public static function statuts(): array
    {
        return [
            self::STATUT_BROUILLON,
            self::STATUT_EN_COURS,
            self::STATUT_PLANIFIE,
            self::STATUT_TERRAIN,
            self::STATUT_EXPERTISE,
            self::STATUT_CLOTURE,
            self::STATUT_ARCHIVE,
        ];
    }

    protected $fillable = [
        'reference',
        'titre',
        'client_id',
        'site_id',
        'mission_id',
        'lab_centre_group_id',
        'lien_dossier_id',
        'statut',
        'date_debut',
        'date_fin_prevue',
        'maitre_ouvrage',
        'entreprise_chantier',
        'notes',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'date_debut' => 'date',
            'date_fin_prevue' => 'date',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (Dossier $dossier) {
            if (empty($dossier->reference)) {
                $dossier->reference = $dossier->newReference();
            }
        });
    }

    public function newReference(): string
    {
        $site = $this->site_id ? Site::query()->find($this->site_id) : null;

        return app(DocumentSequenceService::class)->next(
            DocumentSequence::TYPE_DOSSIER,
            ClientFilialeResolver::codeForCentre(
                $this->lab_centre_group_id ? (int) $this->lab_centre_group_id : null,
                ClientFilialeResolver::codeForSite($site),
            ),
        );
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(Site::class);
    }

    public function mission(): BelongsTo
    {
        return $this->belongsTo(Mission::class);
    }

    public function centreGroup(): BelongsTo
    {
        return $this->belongsTo(LabCentreGroup::class, 'lab_centre_group_id');
    }

    public function lienDossier(): BelongsTo
    {
        return $this->belongsTo(Dossier::class, 'lien_dossier_id');
    }

    public function createur(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function contacts(): HasMany
    {
        return $this->hasMany(DossierContact::class);
    }

    public function missions(): HasMany
    {
        return $this->hasMany(Mission::class, 'dossier_id');
    }

    public function quotes(): HasMany
    {
        return $this->hasMany(Quote::class, 'dossier_id');
    }

    public function bonsCommande(): HasMany
    {
        return $this->hasMany(BonCommande::class, 'dossier_id');
    }

    public function bonsLivraison(): HasMany
    {
        return $this->hasMany(BonLivraison::class, 'dossier_id');
    }

    public function attachments(): MorphMany
    {
        return $this->morphMany(Attachment::class, 'attachable');
    }

    public function scopeOrdonne(Builder $query): Builder
    {
        return $query->orderByDesc('date_debut')->orderBy('reference');
    }

    /**
     * When a single dossier exists for this client + chantier, return its id (auto-link devis).
     */
    public static function resolveUniqueIdForClientSite(int $clientId, int $siteId): ?int
    {
        $ids = static::query()
            ->where('client_id', $clientId)
            ->where('site_id', $siteId)
            ->pluck('id');

        return $ids->count() === 1 ? (int) $ids->first() : null;
    }
}
