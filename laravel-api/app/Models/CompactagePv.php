<?php

namespace App\Models;

use App\Models\Concerns\LimiteAuxCentres;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/** PV d'essai de compactage : points contrôlés sur le chantier, comparés au Proctor de référence. */
class CompactagePv extends Model
{
    use LimiteAuxCentres;
    use SoftDeletes;

    protected $table = 'compactage_pvs';

    protected $fillable = [
        'numero_pv', 'reference_labo', 'date_prelevement', 'date_emission', 'situation', 'client_id', 'site_id', 'dossier_id', 'entreprise',
        'technicien_id', 'lab_centre_group_id', 'proctor_pv_id', 'proctor_reference', 'proctor_sigle', 'proctor_norme', 'proctor_masse_volumique',
        'proctor_teneur_eau', 'compactage_commentaire_id', 'points_commentaire', 'commentaire', 'commentaire_manuel', 'complet', 'statut', 'cloture_at',
        'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'date_prelevement' => 'date:Y-m-d', 'date_emission' => 'date:Y-m-d', 'points_commentaire' => 'array', 'commentaire_manuel' => 'boolean',
            'complet' => 'boolean', 'proctor_masse_volumique' => 'float', 'proctor_teneur_eau' => 'float', 'cloture_at' => 'datetime',
        ];
    }

    public function points(): HasMany
    {
        return $this->hasMany(CompactagePoint::class)->orderBy('ordre');
    }

    public function historiques(): HasMany
    {
        return $this->hasMany(CompactageHistorique::class)->orderByDesc('id');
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

    public function proctor(): BelongsTo
    {
        return $this->belongsTo(ProctorPv::class, 'proctor_pv_id');
    }

    public function commentaireType(): BelongsTo
    {
        return $this->belongsTo(CompactageCommentaire::class, 'compactage_commentaire_id');
    }
}
