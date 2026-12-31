<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/** PV d'essai Proctor : un prélèvement, ses échantillons compactés, la courbe et l'optimum qui en découlent. */
class ProctorPv extends Model
{
    use \App\Models\Concerns\LimiteAuxCentres;

    use SoftDeletes;

    public const NORMES = ['nf_p94_093' => 'NF P 94-093 (2014)', 'en_13286_2' => 'EN 13286-2 (2010)'];

    public const TYPES = ['normal' => 'Proctor normal', 'modifie' => 'Proctor modifié'];

    public const PRELEVE_PAR = ['s2g' => 'S2G', 'client' => 'Client', 'autre' => 'Autre'];

    /** Tamis de refus saisis selon la norme (en mm). */
    public const REFUS = ['nf_p94_093' => ['5', '20'], 'en_13286_2' => ['16', '31.5', '63']];

    protected $table = 'proctor_pvs';

    protected $fillable = [
        'reference_labo', 'reference_rapport', 'norme', 'type_proctor', 'client_id', 'site_id', 'dossier_id', 'lab_centre_group_id', 'technicien_id',
        'date_prelevement', 'lieu_prelevement', 'date_reception', 'date_essai', 'date_emission', 'profondeur', 'nature_materiau', 'couleur',
        'etat_reception', 'preleve_par', 'preleve_par_autre', 'designation_materiau', 'provenance', 'destination', 'refus', 'ps', 'dmax', 'type_ps',
        'dame', 'moule', 'courbe_type', 'commentaire', 'commentaire_manuel', 'masse_volumique_seche_max', 'teneur_eau_optimale', 'masse_volumique_corrigee', 'teneur_eau_corrigee', 'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'date_prelevement' => 'date:Y-m-d', 'date_reception' => 'date:Y-m-d', 'date_essai' => 'date:Y-m-d', 'date_emission' => 'date:Y-m-d',
            'refus' => 'array', 'ps' => 'float', 'courbe_type' => 'integer', 'commentaire_manuel' => 'boolean',
            'masse_volumique_seche_max' => 'float', 'teneur_eau_optimale' => 'float', 'masse_volumique_corrigee' => 'float', 'teneur_eau_corrigee' => 'float',
        ];
    }

    public function echantillons(): HasMany
    {
        return $this->hasMany(ProctorEchantillon::class)->orderBy('ordre');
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
