<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\AttachementService;
use App\Services\BonLivraisonDeliveryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Module Facturation (lot 1) : fenêtre « Rapports » et création d'attachement depuis les devis. */
class AttachementController extends Controller
{
    public function __construct(
        private readonly AttachementService $attachements,
        private readonly BonLivraisonDeliveryService $deliveryService,
    ) {}

    /** GET /facturation/rapports — rapports facturés / non facturés. */
    public function rapports(Request $request): JsonResponse
    {
        if (! $request->user()?->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'onglet' => 'nullable|in:factures,non_factures',
            'client_id' => 'nullable|integer',
            'site_id' => 'nullable|integer',
            'dossier_id' => 'nullable|integer',
            'bon_commande_id' => 'nullable|integer',
            'quote_id' => 'nullable|integer',
            'statut' => 'nullable|string|max:40',
            'search' => 'nullable|string|max:120',
        ]);

        return response()->json($this->attachements->rapports($data));
    }

    /** GET /attachements/preparer?quote_ids[]=… — jalons et références rapport sélectionnables. */
    public function preparer(Request $request): JsonResponse
    {
        if (! $this->mayCreate($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'quote_ids' => 'required|array|min:1|max:50',
            'quote_ids.*' => 'required|integer',
        ]);

        try {
            return response()->json($this->attachements->prepare($data['quote_ids']));
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    /** POST /attachements — crée l'attachement (code, date, client, chantier, devis, BC, jalons, références). */
    public function store(Request $request): JsonResponse
    {
        if (! $this->mayCreate($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'quote_ids' => 'required|array|min:1|max:50',
            'quote_ids.*' => 'required|integer',
            'contact_id' => 'nullable|integer',
            'notes' => 'nullable|string|max:2000',
            'jalons' => 'required|array|min:1',
            'jalons.*.bon_commande_id' => 'required|integer',
            'jalons.*.jalon_key' => 'required|string|max:120',
            'jalons.*.rapport_ids' => 'present|array',
            'jalons.*.rapport_ids.*' => 'integer',
        ]);

        try {
            $bl = $this->attachements->create(
                $data['quote_ids'],
                $data['jalons'],
                $request->user(),
                isset($data['contact_id']) ? (int) $data['contact_id'] : null,
                $data['notes'] ?? null,
            );
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json($this->deliveryService->formatBonLivraison($bl), 201);
    }

    private function mayCreate(Request $request): bool
    {
        $user = $request->user();

        return $user !== null && ($user->isLabAdmin() || $user->isResponsable());
    }
}
