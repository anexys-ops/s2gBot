<?php

namespace App\Models;

use App\Models\Catalogue\Article;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BonLivraisonLigne extends Model
{
    protected $table = 'bons_livraison_lignes';

    protected $fillable = [
        'bon_livraison_id',
        'bon_commande_id',
        'bon_commande_ligne_id',
        'rapport_bc_id',
        'jalon_key',
        'ref_article_id',
        'libelle',
        'reference',
        'quantite_livree',
        'unite',
        'montant_ht',
    ];

    public function rapportBc(): BelongsTo
    {
        return $this->belongsTo(RapportBC::class, 'rapport_bc_id');
    }

    public function bonCommande(): BelongsTo
    {
        return $this->belongsTo(BonCommande::class, 'bon_commande_id');
    }

    public function bonLivraison(): BelongsTo
    {
        return $this->belongsTo(BonLivraison::class, 'bon_livraison_id');
    }

    public function bonCommandeLigne(): BelongsTo
    {
        return $this->belongsTo(BonCommandeLigne::class, 'bon_commande_ligne_id');
    }

    public function article(): BelongsTo
    {
        return $this->belongsTo(Article::class, 'ref_article_id');
    }
}
