<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Commentaire type d'un rapport de compactage (CC1 à CC6). */
class CompactageCommentaire extends Model
{
    protected $table = 'compactage_commentaires';

    protected $fillable = ['code', 'libelle', 'actif'];

    protected function casts(): array
    {
        return ['actif' => 'boolean'];
    }
}
