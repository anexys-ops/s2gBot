<?php

namespace App\Models;

use App\Models\ModuleSetting;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class RapportBC extends Model
{
    /** Droits par centre : un rapport suit le centre de son bon de commande. */
    protected static function booted(): void
    {
        static::addGlobalScope('centres', function (\Illuminate\Database\Eloquent\Builder $query) {
            if (\App\Support\CentreAccess::ids() !== null) {
                $query->whereHas('bonCommande');
            }
        });
    }

    protected $table = 'rapport_bcs';

    public const STATUT_BROUILLON    = 'brouillon';
    /** Rapport joint par le responsable (contrôle ou labo), en attente de l'assistante technique. */
    public const STATUT_REFERENCEMENT = 'referencement';
    public const STATUT_PRELIMINAIRE = 'preliminaire';
    public const STATUT_VALIDE       = 'valide';
    public const STATUT_ARCHIVE      = 'archive';

    public const DEFAULT_STATUTS = [
        self::STATUT_BROUILLON,
        self::STATUT_PRELIMINAIRE,
        self::STATUT_VALIDE,
        self::STATUT_ARCHIVE,
    ];

    protected $fillable = [
        'numero',
        'titre',
        'statut',
        'bon_commande_id',
        'ordre_mission_id',
        'mission_task_id',
        'jalon_article_id',
        'jalon_key',
        'jalon_label',
        'numero_pv',
        'reference_labo',
        'charge_affaires_id',
        'page_garde_type',
        'reference_rapport',
        'ref_centre_code',
        'ref_initiales',
        'ref_groupe_code',
        'ref_sequence',
        'ref_year',
        'created_by',
        'notes',
    ];

    /** Types de page de garde proposés. */
    public const PAGE_GARDE_TYPES = [
        'in_situ'     => 'In situ',
        'laboratoire' => 'Laboratoire',
    ];

    /** Initiales d'un nom : première lettre des deux premiers mots (ex. « Fahd Hajjami » → FH). */
    public static function initialesFromName(?string $name): string
    {
        $words = preg_split('/[\s\-]+/u', trim((string) $name), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $letters = '';
        foreach (array_slice($words, 0, 2) as $w) {
            $letters .= mb_substr($w, 0, 1);
        }
        $letters = \Illuminate\Support\Str::ascii($letters);

        return strtoupper(preg_replace('/[^A-Za-z]/', '', $letters) ?? '');
    }

    /** Prochain numéro séquentiel pour un groupe d'articles et une année. */
    public static function nextRefSequence(string $groupeCode, int $year, ?int $exceptId = null): int
    {
        $max = static::query()
            ->where('ref_groupe_code', $groupeCode)
            ->where('ref_year', $year)
            ->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))
            ->max('ref_sequence');

        return ((int) $max) + 1;
    }

    /** Assemble la référence : CENTRE-INITIALES/SEQGROUPE/AA (ex. MO-FH/61ID/26). */
    public static function formatReference(string $centre, string $initiales, int|string $sequence, string $groupe, int $year): string
    {
        return sprintf('%s-%s/%s%s/%02d', $centre, $initiales, $sequence, $groupe, $year % 100);
    }

    /**
     * Découpe une référence saisie à la main pour garder le séquentiel à jour.
     *
     * @return array{centre: string, initiales: string, sequence: int, groupe: string, year: int}|null
     */
    public static function parseReference(string $reference): ?array
    {
        if (! preg_match('/^\s*([A-Za-z0-9]+)-([A-Za-z]+)\/(\d+)([A-Za-z0-9]+)\/(\d{2,4})\s*$/', $reference, $m)) {
            return null;
        }
        $year = (int) $m[5];
        if ($year < 100) {
            $year += 2000;
        }

        return [
            'centre'    => strtoupper($m[1]),
            'initiales' => strtoupper($m[2]),
            'sequence'  => (int) $m[3],
            'groupe'    => strtoupper($m[4]),
            'year'      => $year,
        ];
    }

    public static function nextNumero(): string
    {
        $year = now()->year;
        $prefix = "RAP-{$year}-";
        $last = static::query()
            ->where('numero', 'like', "{$prefix}%")
            ->orderByDesc('numero')
            ->value('numero');
        $seq = $last ? ((int) substr($last, strlen($prefix))) + 1 : 1;
        return $prefix . str_pad($seq, 4, '0', STR_PAD_LEFT);
    }

    /** Statuts configurables (défauts si non configurés). */
    public static function getStatuts(): array
    {
        $settings = ModuleSetting::query()->where('module_key', 'rapport_bc')->value('settings') ?? [];
        $statuts = $settings['statuts'] ?? null;
        return (is_array($statuts) && count($statuts) > 0) ? $statuts : self::DEFAULT_STATUTS;
    }

    public function bonCommande(): BelongsTo
    {
        return $this->belongsTo(BonCommande::class, 'bon_commande_id');
    }

    public function ordreMission(): BelongsTo
    {
        return $this->belongsTo(OrdreMission::class, 'ordre_mission_id');
    }

    public function missionTask(): BelongsTo
    {
        return $this->belongsTo(MissionTask::class, 'mission_task_id');
    }

    public function jalonArticle(): BelongsTo
    {
        return $this->belongsTo(\App\Models\Catalogue\Article::class, 'jalon_article_id');
    }

    public function chargeAffaires(): BelongsTo
    {
        return $this->belongsTo(User::class, 'charge_affaires_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function versions(): HasMany
    {
        return $this->hasMany(RapportBCVersion::class, 'rapport_bc_id')->orderByDesc('version_number');
    }

    public function suivis(): HasMany { return $this->hasMany(RapportBCSuivi::class, 'rapport_bc_id')->latest('created_at'); }

    public function taches(): BelongsToMany
    {
        return $this->belongsToMany(MissionTask::class, 'rapport_bc_taches', 'rapport_bc_id', 'mission_task_id');
    }

    public function bonsLivraison(): BelongsToMany
    {
        return $this->belongsToMany(BonLivraison::class, 'bon_livraison_rapport_bcs', 'rapport_bc_id', 'bon_livraison_id')
            ->withPivot('notes')
            ->withTimestamps();
    }
}
