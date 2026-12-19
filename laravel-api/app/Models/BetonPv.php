<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/** PV de prélèvement béton : une ligne par prélèvement, ses éprouvettes sont générées automatiquement. */
class BetonPv extends Model
{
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
        'rapport_infos',
    ];

    protected function casts(): array
    {
        return [
            'rapport_infos' => 'array',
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
