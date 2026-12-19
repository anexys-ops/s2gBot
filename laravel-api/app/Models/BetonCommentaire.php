<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Commentaire béton paramétrable : sélectionné selon type de contrôle, classe, âge et plage de résistance. */
class BetonCommentaire extends Model
{
    /** Types de contrôle repris de l'application actuelle. */
    public const TYPES = [
        'CP' => 'Compression',
        'CPDT' => 'Compression (CPDT)',
        'CV' => 'Convenance',
        'FL' => 'Traction par flexion',
        'TR' => 'Traction par fendage',
    ];

    protected $table = 'beton_commentaires';

    protected $fillable = [
        'code', 'libelle', 'type_controle', 'classe_beton', 'age_valeur', 'age_unite',
        'valeur_min', 'valeur_max', 'position', 'actif',
    ];

    protected function casts(): array
    {
        return ['age_valeur' => 'integer', 'valeur_min' => 'float', 'valeur_max' => 'float', 'actif' => 'boolean'];
    }
}
