<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Commentaire généré pour un PV béton et un âge, une fois toutes les éprouvettes de cet âge validées. */
class BetonPvCommentaire extends Model
{
    protected $table = 'beton_pv_commentaires';

    protected $fillable = ['beton_pv_id', 'age_valeur', 'age_unite', 'beton_commentaire_id', 'resistance_moyenne', 'texte', 'texte_manuel', 'date_emission', 'emis_at', 'emis_par', 'statut', 'annexe'];

    /** Circuit de validation du rapport. */
    public const STATUTS = ['01' => 'Validation responsable laboratoire', '10' => 'Validation responsable contrôle', '20' => 'Validation directeur technique', '30' => 'À imprimer'];

    protected function casts(): array
    {
        return ['age_valeur' => 'integer', 'resistance_moyenne' => 'float', 'texte_manuel' => 'boolean', 'annexe' => 'boolean', 'date_emission' => 'date:Y-m-d', 'emis_at' => 'datetime'];
    }

    public function pv(): BelongsTo
    {
        return $this->belongsTo(BetonPv::class, 'beton_pv_id');
    }

    public function historiques(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(BetonRapportHistorique::class, 'beton_pv_commentaire_id')->orderByDesc('id');
    }

    public function commentaire(): BelongsTo
    {
        return $this->belongsTo(BetonCommentaire::class, 'beton_commentaire_id');
    }
}
