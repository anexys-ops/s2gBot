<?php

namespace App\Http\Controllers\Api;

use App\Support\ListQuery;
use App\Http\Controllers\Controller;
use App\Models\CommercialOffering;
use App\Models\StockMovement;
use App\Services\StockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class CommercialOfferingController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user->canViewEquipment()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $q = CommercialOffering::query()->with('equipment');
        ListQuery::filter($q, $request, null);
        ListQuery::sort($q, $request, [
            'nom' => 'commercial_offerings.name',
            'created_at' => 'commercial_offerings.created_at',
            'numero' => 'commercial_offerings.code',
        ], $request->filled('sort') ? ListQuery::DEFAULT_SORT : 'nom');

        if ($request->boolean('active_only', false)) {
            $q->where('active', true);
        }

        if ($search = trim((string) $request->query('search', ''))) {
            $q->where(function ($qq) use ($search) {
                $qq->where('name', 'like', '%'.$search.'%')
                    ->orWhere('code', 'like', '%'.$search.'%')
                    ->orWhere('description', 'like', '%'.$search.'%');
            });
        }

        if ($request->filled('kind')) {
            $q->where('kind', $request->query('kind'));
        }

        if ($request->has('track_stock')) {
            $q->where('track_stock', $request->boolean('track_stock'));
        }

        $perPage = min(100, max(1, (int) $request->query('per_page', 50)));

        return response()->json($q->paginate($perPage));
    }

    public function store(Request $request): JsonResponse
    {
        if (! $request->user()->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $validated = $request->validate([
            'code' => 'nullable|string|max:64|unique:commercial_offerings,code',
            'name' => 'required|string|max:255',
            'description' => 'nullable|string',
            'kind' => ['required', Rule::in([CommercialOffering::KIND_PRODUCT, CommercialOffering::KIND_SERVICE])],
            'unit' => 'nullable|string|max:32',
            'purchase_price_ht' => 'nullable|numeric|min:0',
            'sale_price_ht' => 'nullable|numeric|min:0',
            'default_tva_rate' => 'nullable|numeric|min:0|max:100',
            'stock_quantity' => 'nullable|numeric|min:0',
            'track_stock' => 'nullable|boolean',
            'active' => 'nullable|boolean',
            'equipment_id' => 'nullable|integer|exists:equipments,id',
        ]);

        $row = CommercialOffering::create([
            'code' => $validated['code'] ?? null,
            'name' => $validated['name'],
            'description' => $validated['description'] ?? null,
            'kind' => $validated['kind'],
            'unit' => $validated['unit'] ?? null,
            'purchase_price_ht' => $validated['purchase_price_ht'] ?? 0,
            'sale_price_ht' => $validated['sale_price_ht'] ?? 0,
            'default_tva_rate' => $validated['default_tva_rate'] ?? 20,
            'stock_quantity' => $validated['stock_quantity'] ?? 0,
            'track_stock' => $validated['track_stock'] ?? false,
            'active' => $validated['active'] ?? true,
            'equipment_id' => $validated['equipment_id'] ?? null,
        ]);

        return response()->json($row->load('equipment'), 201);
    }

    public function show(Request $request, CommercialOffering $commercialOffering): JsonResponse
    {
        if (! $request->user()->canViewEquipment()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        return response()->json($commercialOffering->load('equipment'));
    }

    public function update(Request $request, CommercialOffering $commercialOffering): JsonResponse
    {
        if (! $request->user()->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:64', Rule::unique('commercial_offerings', 'code')->ignore($commercialOffering->id)],
            'name' => 'sometimes|string|max:255',
            'description' => 'nullable|string',
            'kind' => ['sometimes', Rule::in([CommercialOffering::KIND_PRODUCT, CommercialOffering::KIND_SERVICE])],
            'unit' => 'nullable|string|max:32',
            'purchase_price_ht' => 'nullable|numeric|min:0',
            'sale_price_ht' => 'nullable|numeric|min:0',
            'default_tva_rate' => 'nullable|numeric|min:0|max:100',
            'stock_quantity' => 'nullable|numeric|min:0',
            'track_stock' => 'nullable|boolean',
            'active' => 'nullable|boolean',
            'equipment_id' => 'nullable|integer|exists:equipments,id',
        ]);

        // Une correction du stock depuis la fiche est tracée comme un ajustement.
        $previousStock = (float) $commercialOffering->stock_quantity;
        $newStock = array_key_exists('stock_quantity', $validated) && $validated['stock_quantity'] !== null
            ? round((float) $validated['stock_quantity'], 3) : null;
        unset($validated['stock_quantity']);

        $commercialOffering->fill($validated);
        $commercialOffering->save();

        if ($newStock !== null && abs($newStock - $previousStock) > 0.0005) {
            $moved = app(StockService::class)->move(
                $commercialOffering->id, StockMovement::KIND_AJUSTEMENT, $newStock - $previousStock,
                $request->user()->id, 'Correction depuis la fiche produit',
            );
            if (! $moved) {
                $commercialOffering->update(['stock_quantity' => $newStock]);
            }
        }

        return response()->json($commercialOffering->fresh()->load('equipment'));
    }

    public function destroy(Request $request, CommercialOffering $commercialOffering): JsonResponse
    {
        if (! $request->user()->isLabAdmin()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $commercialOffering->delete();

        return response()->json(null, 204);
    }

    /** GET commercial-offerings/{id}/stock-movements — historique des mouvements de stock. */
    public function stockMovements(Request $request, CommercialOffering $commercialOffering): JsonResponse
    {
        if (! $request->user()->canViewEquipment()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        return response()->json(
            StockMovement::query()->with(['user:id,name', 'bonLivraisonLigne:id,bon_livraison_id', 'bonLivraisonLigne.bonLivraison:id,numero'])
                ->where('commercial_offering_id', $commercialOffering->id)
                ->orderByDesc('id')->limit(200)->get()
        );
    }

    /** POST commercial-offerings/{id}/stock-movements — entrée, sortie ou inventaire (admin). */
    public function storeStockMovement(Request $request, CommercialOffering $commercialOffering, StockService $stock): JsonResponse
    {
        if (! $request->user()->isLabAdmin()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'kind' => ['required', Rule::in([StockMovement::KIND_ENTREE, StockMovement::KIND_SORTIE, StockMovement::KIND_AJUSTEMENT])],
            'quantity' => 'required|numeric|min:0|max:99999999',
            'notes' => 'nullable|string|max:500',
        ]);
        if (! $commercialOffering->track_stock || $commercialOffering->kind !== CommercialOffering::KIND_PRODUCT) {
            return response()->json(['message' => 'Ce produit n\'est pas suivi en stock.'], 422);
        }
        $qty = (float) $data['quantity'];
        $delta = match ($data['kind']) {
            StockMovement::KIND_ENTREE => $qty,
            StockMovement::KIND_SORTIE => -$qty,
            // Inventaire : la quantité saisie est le stock compté.
            default => $qty - (float) $commercialOffering->stock_quantity,
        };
        if ($delta == 0.0 && $data['kind'] !== StockMovement::KIND_AJUSTEMENT) {
            return response()->json(['message' => 'Quantité nulle.'], 422);
        }
        $movement = $stock->move($commercialOffering->id, $data['kind'], $delta, $request->user()->id, $data['notes'] ?? null);

        return response()->json([
            'movement' => $movement?->load('user:id,name'),
            'offering' => $commercialOffering->fresh()->load('equipment'),
        ], 201);
    }
}
