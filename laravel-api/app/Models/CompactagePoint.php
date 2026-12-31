<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Point de compactage contrôlé (P1, P2…) : mesures saisies et résultats calculés. */
class CompactagePoint extends Model
{
    protected $table = 'compactage_points';

    protected $fillable = ['compactage_pv_id', 'ordre', 'numero', 'point_implantation', 'implantation', 'nature', 'mesures', 'teneur_eau',
        'masse_volumique_humide', 'masse_volumique_seche', 'indice_compactage'];

    protected function casts(): array
    {
        return ['mesures' => 'array', 'ordre' => 'integer', 'teneur_eau' => 'float', 'masse_volumique_humide' => 'float',
            'masse_volumique_seche' => 'float', 'indice_compactage' => 'float'];
    }
}
