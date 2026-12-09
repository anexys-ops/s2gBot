<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockMovement extends Model
{
    public const KIND_SORTIE_BL = 'sortie_bl';

    public const KIND_ENTREE = 'entree';

    public const KIND_SORTIE = 'sortie';

    public const KIND_AJUSTEMENT = 'ajustement';

    protected $fillable = [
        'commercial_offering_id',
        'kind',
        'quantity',
        'stock_after',
        'bon_livraison_ligne_id',
        'notes',
        'user_id',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'stock_after' => 'decimal:3',
        ];
    }

    public function offering(): BelongsTo
    {
        return $this->belongsTo(CommercialOffering::class, 'commercial_offering_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function bonLivraisonLigne(): BelongsTo
    {
        return $this->belongsTo(BonLivraisonLigne::class, 'bon_livraison_ligne_id');
    }
}
