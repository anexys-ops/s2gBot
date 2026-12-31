<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Encaissement;
use App\Models\Invoice;
use App\Services\RecouvrementService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

/** Suivi des factures, recouvrement par chargé affecté et règlements répartis sur plusieurs factures. */
class RecouvrementController extends Controller
{
    public function __construct(private readonly RecouvrementService $recouvrement) {}

    public function options(Request $request): JsonResponse
    {
        return $this->guard($request, fn () => $this->recouvrement->options($request->user()));
    }

    /** GET /facturation/factures — fenêtre « Factures ». */
    public function factures(Request $request): JsonResponse
    {
        $data = $request->validate($this->filtres());

        return $this->guard($request, fn () => ['data' => $this->recouvrement->factures($data, $request->user())]);
    }

    /** GET /recouvrement/factures — factures envoyées, limitées à celles du chargé connecté (le responsable voit tout). */
    public function recouvrement(Request $request): JsonResponse
    {
        $data = $request->validate($this->filtres());

        return $this->guard($request, fn () => ['data' => $this->recouvrement->factures($data, $request->user(), true)]);
    }

    public function facture(Request $request, Invoice $invoice): JsonResponse
    {
        return $this->guard($request, fn () => $this->recouvrement->detail($invoice));
    }

    /** PUT /facturation/factures/{invoice} — bouton « Modifier » : suivi, dates, agent, chargé de recouvrement, RIB… */
    public function modifier(Request $request, Invoice $invoice): JsonResponse
    {
        $data = $request->validate([
            'suivi' => ['nullable', Rule::in(array_keys(RecouvrementService::SUIVI))],
            'date_envoi' => 'nullable|date',
            'date_accuse' => 'nullable|date',
            'agent_suivi_id' => 'nullable|integer|exists:users,id',
            'charge_recouvrement_id' => 'nullable|integer|exists:users,id',
            'rib' => 'nullable|string|max:120',
            'modalites_paiement' => 'nullable|string|max:160',
            'transmis_par' => 'nullable|string|max:120',
            'adresse_facturation_libre' => 'nullable|string|max:500',
        ]);

        return $this->guard($request, fn () => $this->recouvrement->detail($this->recouvrement->modifier($invoice, $data, $request->user())));
    }

    /** POST /recouvrement/affectation — le responsable affecte des factures à un chargé de recouvrement. */
    public function affecter(Request $request): JsonResponse
    {
        $data = $request->validate(['ids' => 'required|array|min:1|max:500', 'ids.*' => 'integer', 'charge_recouvrement_id' => 'nullable|integer|exists:users,id']);

        return $this->guard($request, function () use ($data, $request) {
            foreach (Invoice::query()->whereIn('id', $data['ids'])->get() as $invoice) {
                $this->recouvrement->modifier($invoice, ['charge_recouvrement_id' => $data['charge_recouvrement_id'] ?? null], $request->user());
            }

            return ['affectees' => count($data['ids'])];
        });
    }

    /** GET /reglements-clients/a-regler — factures non soldées d'un client, avec leur reste à régler. */
    public function aRegler(Request $request): JsonResponse
    {
        $data = $request->validate(['client_id' => 'required|integer|exists:clients,id']);

        return $this->guard($request, fn () => ['data' => $this->recouvrement->aRegler((int) $data['client_id'])]);
    }

    public function encaissements(Request $request): JsonResponse
    {
        $data = $request->validate(['client_id' => 'nullable|integer', 'du' => 'nullable|date', 'au' => 'nullable|date']);

        return $this->guard($request, fn () => ['data' => $this->recouvrement->encaissements($data)]);
    }

    /** POST /reglements-clients — un règlement, réparti sur une ou plusieurs factures du client. */
    public function encaisser(Request $request): JsonResponse
    {
        $data = $request->validate([
            'client_id' => 'required|integer|exists:clients,id',
            'date_reglement' => 'required|date',
            'date_echeance' => 'nullable|date',
            'reference' => 'nullable|string|max:120',
            'mode' => ['required', Rule::in(array_keys(Encaissement::MODES))],
            'banque' => 'nullable|string|max:120',
            'rib' => 'nullable|string|max:120',
            'beneficiaire' => 'nullable|string|max:160',
            'montant' => 'required|numeric|gt:0',
            'notes' => 'nullable|string|max:2000',
            'affectations' => 'required|array|min:1|max:200',
            'affectations.*.invoice_id' => 'required|integer',
            'affectations.*.montant' => 'required|numeric|min:0',
        ]);

        return $this->guard($request, fn () => ['id' => $this->recouvrement->encaisser($data, $request->user())->id], 201);
    }

    public function listes(Request $request): JsonResponse
    {
        return $this->guard($request, fn () => ['data' => $this->recouvrement->listes()]);
    }

    public function listeStore(Request $request): JsonResponse
    {
        $data = $request->validate(['type' => 'required|in:banque,rib', 'libelle' => 'required|string|max:160', 'actif' => 'sometimes|boolean']);

        return $this->guard($request, fn () => $this->recouvrement->saveListe(null, $data), 201, true);
    }

    public function listeUpdate(Request $request, int $liste): JsonResponse
    {
        $data = $request->validate(['libelle' => 'required|string|max:160', 'actif' => 'sometimes|boolean']);

        return $this->guard($request, fn () => $this->recouvrement->saveListe($liste, $data), 200, true);
    }

    /** @return array<string, string> */
    private function filtres(): array
    {
        return ['client_id' => 'nullable|integer', 'numero' => 'nullable|string|max:60', 'chantier' => 'nullable|string|max:120', 'du' => 'nullable|date', 'au' => 'nullable|date',
            'suivi' => 'nullable|string|max:20', 'reglement' => 'nullable|string|max:20', 'agent_id' => 'nullable|integer', 'charge_id' => 'nullable|integer'];
    }

    private function guard(Request $request, callable $fn, int $status = 200, bool $responsable = false): JsonResponse
    {
        $user = $request->user();
        if (! $this->recouvrement->mayAccess($user) || ($responsable && ! $this->recouvrement->isManager($user))) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        try {
            return response()->json($fn(), $status);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }
}
