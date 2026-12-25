<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Éprouvette d'un PV béton : âge, date d'essai calculée, mesures et résultats d'écrasement. */
class BetonEprouvette extends Model
{
    public const STATUT_EN_ATTENTE = 'en_attente';

    public const STATUT_SAISI = 'saisi';

    public const STATUT_VALIDE = 'valide';

    /** Mesures saisies à l'écrasement. */
    public const MESURES = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'masse', 'charge'];

    protected $table = 'beton_eprouvettes';

    protected $fillable = [
        'beton_pv_id', 'ordre', 'numero', 'age_valeur', 'age_unite', 'age_heures', 'date_essai', 'statut',
        'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'moyen_diametre', 'moyen_hauteur',
        'masse', 'charge', 'masse_volumique', 'resistance', 'etat_surface', 'type_rupture', 'etat_humidite',
        'date_ecrasement', 'saisi_par', 'valide_par', 'valide_at',
    ];

    protected function casts(): array
    {
        $floats = array_fill_keys([...self::MESURES, 'moyen_diametre', 'moyen_hauteur', 'resistance'], 'float');

        return $floats + [
            'date_essai' => 'date:Y-m-d',
            'date_ecrasement' => 'date:Y-m-d',
            'valide_at' => 'datetime',
            'ordre' => 'integer',
            'age_valeur' => 'integer',
            'age_heures' => 'integer',
            'masse_volumique' => 'integer',
        ];
    }

    /** Âge affiché : « 7 J », « 16 H » ou « 7 J 8 H » (jours et heures). */
    public function ageLabel(): string
    {
        return $this->age_valeur.' '.($this->age_unite === 'H' ? 'H' : 'J').($this->age_unite !== 'H' && $this->age_heures > 0 ? ' '.$this->age_heures.' H' : '');
    }

    /** Âge total en heures, pour ordonner et comparer les éprouvettes. */
    public function ageEnHeures(): int
    {
        return $this->age_unite === 'H' ? $this->age_valeur : $this->age_valeur * 24 + (int) $this->age_heures;
    }

    public function pv(): BelongsTo
    {
        return $this->belongsTo(BetonPv::class, 'beton_pv_id');
    }
}
