<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Lieu de prélèvement béton proposé à la saisie du PV (poteaux RDC, PH 1er étage…). */
class BetonLieu extends Model
{
    protected $table = 'beton_lieux';

    protected $fillable = ['libelle', 'actif'];

    protected function casts(): array
    {
        return ['actif' => 'boolean'];
    }
}
