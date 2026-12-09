<?php

namespace App\Services;

use App\Models\BonLivraison;
use App\Models\CommercialOffering;
use App\Models\StockMovement;
use Illuminate\Support\Facades\DB;

/**
 * Mouvements de stock des produits suivis (CommercialOffering::track_stock).
 * Chaque mouvement met à jour stock_quantity sous verrou et garde le stock résultant.
 */
class StockService
{
    /** Sortie de stock des produits livrés à la validation d'un BL (idempotent par ligne de BL). */
    public function applyDelivery(BonLivraison $bl, ?int $userId): int
    {
        $bl->loadMissing('lignes.bonCommandeLigne');
        $count = 0;
        foreach ($bl->lignes as $ligne) {
            $offeringId = (int) ($ligne->bonCommandeLigne?->commercial_offering_id ?? 0);
            $qty = (float) $ligne->quantite_livree;
            if ($offeringId <= 0 || $qty <= 0) {
                continue;
            }
            if (StockMovement::query()->where('bon_livraison_ligne_id', $ligne->id)->exists()) {
                continue;
            }
            $moved = $this->move($offeringId, StockMovement::KIND_SORTIE_BL, -$qty, $userId, 'BL '.$bl->numero, $ligne->id);
            $count += $moved ? 1 : 0;
        }

        return $count;
    }

    /** Mouvement manuel ou automatique ; null si le produit n'est pas suivi en stock. */
    public function move(int $offeringId, string $kind, float $quantity, ?int $userId, ?string $notes = null, ?int $blLigneId = null): ?StockMovement
    {
        return DB::transaction(function () use ($offeringId, $kind, $quantity, $userId, $notes, $blLigneId) {
            /** @var CommercialOffering|null $offering */
            $offering = CommercialOffering::query()->lockForUpdate()->find($offeringId);
            if (! $offering || ! $offering->track_stock || $offering->kind !== CommercialOffering::KIND_PRODUCT) {
                return null;
            }
            $after = round((float) $offering->stock_quantity + $quantity, 3);
            $offering->update(['stock_quantity' => $after]);

            return StockMovement::query()->create([
                'commercial_offering_id' => $offering->id,
                'kind' => $kind,
                'quantity' => round($quantity, 3),
                'stock_after' => $after,
                'bon_livraison_ligne_id' => $blLigneId,
                'notes' => $notes,
                'user_id' => $userId,
            ]);
        });
    }
}
