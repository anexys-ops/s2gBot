<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BonLivraison;
use App\Services\AttachementService;
use App\Services\AttachementSuiviService;
use App\Services\BonLivraisonDeliveryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Module Facturation (lot 1) : fenêtre « Rapports » et création d'attachement depuis les devis. */
class AttachementController extends Controller
{
    public function __construct(
        private readonly AttachementService $attachements,
        private readonly BonLivraisonDeliveryService $deliveryService,
        private readonly AttachementSuiviService $suivi,
    ) {}

    /** GET /attachements — liste (agent : ses attachements ; responsable : tous). */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || ! $this->suivi->mayList($user)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'statut' => 'nullable|in:'.implode(',', BonLivraison::ATT_STATUTS),
            'client_id' => 'nullable|integer',
            'agent_id' => 'nullable|integer',
            'search' => 'nullable|string|max:120',
        ]);

        return response()->json([
            'data' => $this->suivi->list($user, $data),
            'responsable' => $this->suivi->isManager($user),
            'agents' => $this->suivi->isManager($user) ? $this->suivi->agents() : [],
        ]);
    }

    /** GET /attachements/{id} — fiche, jalons, simulation, historique. */
    public function show(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $this->suivi->mayAccess($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        return response()->json($this->suivi->detail($bonLivraison, $request->user()));
    }

    /** GET /attachements/{id}/edition — sélecteur de références (attachement en cours). */
    public function edition(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $this->suivi->mayAccess($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        return $this->guard(fn () => $this->suivi->edition($bonLivraison));
    }

    /** PUT /attachements/{id} — interlocuteur, agent (responsable), notes. */
    public function update(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $this->suivi->mayAccess($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'contact_id' => 'sometimes|nullable|integer',
            'agent_id' => 'sometimes|nullable|integer',
            'notes' => 'sometimes|nullable|string|max:2000',
            'commentaire' => 'nullable|string|max:2000',
        ]);

        return $this->guard(function () use ($bonLivraison, $data, $request) {
            $this->suivi->updateEntete($bonLivraison, $data, $request->user());

            return $this->suivi->detail($bonLivraison, $request->user());
        });
    }

    /** POST /attachements/{id}/statut — changement de statut avec commentaire. */
    public function statut(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $this->suivi->mayAccess($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'statut' => 'required|in:'.implode(',', BonLivraison::ATT_STATUTS),
            'commentaire' => 'nullable|string|max:2000',
        ]);

        return $this->guard(function () use ($bonLivraison, $data, $request) {
            $this->suivi->changeStatut($bonLivraison, $data['statut'], $request->user(), $data['commentaire'] ?? null);

            return $this->suivi->detail($bonLivraison, $request->user());
        });
    }

    /** PUT /attachements/{id}/references — ajout / retrait de références par jalon. */
    public function references(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $this->suivi->mayAccess($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'jalons' => 'present|array',
            'jalons.*.bon_commande_id' => 'required|integer',
            'jalons.*.jalon_key' => 'required|string|max:120',
            'jalons.*.rapport_ids' => 'present|array',
            'jalons.*.rapport_ids.*' => 'integer',
            'commentaire' => 'nullable|string|max:2000',
        ]);

        return $this->guard(function () use ($bonLivraison, $data, $request) {
            $this->suivi->updateReferences($bonLivraison, $data['jalons'], $request->user(), $data['commentaire'] ?? null);

            return $this->suivi->detail($bonLivraison, $request->user());
        });
    }

    /** GET /attachements/facture/preparer?ids[]=… — aperçu de la facture (jalons regroupés). */
    public function preparerFacture(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || ! $this->suivi->mayList($user)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate(['ids' => 'required|array|min:1|max:100', 'ids.*' => 'integer']);

        return $this->guard(fn () => $this->suivi->previewFacture($data['ids'], $user));
    }

    /** POST /attachements/facture — « Transformer en facture » (facture brouillon, attachements clôturés). */
    public function facturer(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || ! $this->suivi->mayList($user)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'ids' => 'required|array|min:1|max:100',
            'ids.*' => 'integer',
            'commentaire' => 'nullable|string|max:2000',
        ]);

        try {
            $invoice = $this->suivi->facturer($data['ids'], $user, $data['commentaire'] ?? null);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['id' => (int) $invoice->id, 'number' => $invoice->number, 'amount_ht' => (float) $invoice->amount_ht, 'amount_ttc' => (float) $invoice->amount_ttc], 201);
    }

    private function guard(callable $fn): JsonResponse
    {
        try {
            return response()->json($fn());
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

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
