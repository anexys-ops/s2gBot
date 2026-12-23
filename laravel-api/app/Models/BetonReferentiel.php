<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Tables de référence du PV béton : entreprises, livreurs de béton, dimensions nominales. */
class BetonReferentiel extends Model
{
    public const TYPES = ['entreprise' => 'Entreprises', 'livreur' => 'Livreurs de béton', 'dimension' => 'Dimensions nominales'];

    protected $table = 'beton_referentiels';

    protected $fillable = ['type', 'libelle', 'actif'];

    protected function casts(): array
    {
        return ['actif' => 'boolean'];
    }
}
