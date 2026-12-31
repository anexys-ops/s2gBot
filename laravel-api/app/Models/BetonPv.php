<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/** PV de prélèvement béton : une ligne par prélèvement, ses éprouvettes sont générées automatiquement. */
class BetonPv extends Model
{
    use \App\Models\Concerns\LimiteAuxCentres;

    use SoftDeletes;

    public const TYPE_COMPRESSION = 'compression';

    public const TYPE_FENDAGE = 'fendage';

    public const TYPE_FLEXION = 'flexion';

    public const TYPE_CONVENANCE = 'convenance';

    public const TYPES = [self::TYPE_COMPRESSION, self::TYPE_FENDAGE, self::TYPE_FLEXION, self::TYPE_CONVENANCE];

    protected $table = 'beton_pvs';

    protected $fillable = [
        'numero_pv', 'reference_labo', 'type_essai', 'type_prelevement', 'client_id', 'site_id', 'dossier_id',
        'bon_commande_id', 'lab_centre_group_id', 'technicien_id', 'entreprise', 'classe_beton', 'dimension_nominale',
        'date_prelevement', 'heure_coulage', 'date_reception', 'lieu', 'immeuble', 'temperature_beton',
        'temperature_ambiante', 'affaissement', 'notes', 'created_by',
        'rapport_infos', 'classe_beton_rapport', 'antidate', 'nature_controle', 'type_beton', 'composition',
        'nombre_st', 'affaissements', 'affaissement_type', 'imputations', 'reception_validee_at', 'reception_validee_par',
    ];

    public const NATURES_CONTROLE = ['prelevement' => 'Prélèvement', 'etude' => 'Étude'];

    public const TYPES_BETON = ['compose' => 'Composé', 'livre' => 'Livré', 'confectionne' => 'Confectionné par l’entreprise'];

    public const AFFAISSEMENT_TYPES = ['reel' => 'Affaissement réel', 'cisaillement' => 'Cisaillement'];

    /** Lignes du tableau de composition du béton (matériau → nature, dosage par gâchée ou par m³). */
    public const COMPOSITION = ['ciment' => 'Ciment', 'eau' => 'Eau', 'sable1' => 'Sable 1', 'sable2' => 'Sable 2', 'gravette1' => 'Gravette G1',
        'gravette2' => 'Gravette G2', 'gravette3' => 'Gravette G3', 'adjuvant1' => 'Adjuvant 1', 'adjuvant2' => 'Adjuvant 2'];

    protected function casts(): array
    {
        return [
            'rapport_infos' => 'array',
            'composition' => 'array',
            'affaissements' => 'array',
            'imputations' => 'array',
            'antidate' => 'boolean',
            'nombre_st' => 'integer',
            'reception_validee_at' => 'datetime',
            'date_prelevement' => 'date:Y-m-d',
            'date_reception' => 'date:Y-m-d',
            'temperature_beton' => 'float',
            'temperature_ambiante' => 'float',
            'affaissement' => 'float',
        ];
    }

    public function eprouvettes(): HasMany
    {
        return $this->hasMany(BetonEprouvette::class)->orderBy('ordre');
    }

    public function commentaires(): HasMany
    {
        return $this->hasMany(BetonPvCommentaire::class, 'beton_pv_id')->orderBy('age_unite')->orderBy('age_valeur');
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(Site::class);
    }

    public function technicien(): BelongsTo
    {
        return $this->belongsTo(User::class, 'technicien_id');
    }

    public function centre(): BelongsTo
    {
        return $this->belongsTo(LabCentreGroup::class, 'lab_centre_group_id');
    }
}
