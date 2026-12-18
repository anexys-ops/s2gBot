<?php

namespace App\Http\Controllers\Api\V1;

use App\Support\ListQuery;
use App\Http\Controllers\Controller;
use App\Models\BonLivraison;
use App\Models\BonLivraisonLigne;
use App\Models\RapportBC;
use App\Services\BonLivraisonDeliveryService;
use App\Support\AgencyAccess;
use App\Support\ClientContactDocument;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class BonLivraisonController extends Controller
{
    public function __construct(private readonly BonLivraisonDeliveryService $deliveryService) {}
    public function index(Request $request): JsonResponse
    {
        $q = BonLivraison::query()
            ->with([
                'dossier.site:id,name,address',
                'client',
                'clientContact',
                'lignes.bonCommandeLigne:id,prix_unitaire_ht',
                'bonCommande.quote.deliveryAddress',
                'centreGroup:id,code,name',
                'createur:id,name',
            ]);
        ListQuery::sort($q, $request, [
            'created_at' => 'bons_livraison.created_at',
            'date' => 'bons_livraison.date_livraison',
            'numero' => 'bons_livraison.numero',
            'client' => ListQuery::byClientName('bons_livraison'),
            'statut' => 'bons_livraison.statut',
        ]);
        ListQuery::filter($q, $request);
        if ($request->filled('dossier_id')) {
            $q->where('dossier_id', (int) $request->query('dossier_id'));
        }
        if ($request->filled('statut')) {
            $q->where('statut', (string) $request->query('statut'));
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $like = '%'.$search.'%';
            $q->where(function ($sub) use ($like) {
                $sub->where('numero', 'like', $like)
                    ->orWhereHas('client', fn ($cq) => $cq->where('name', 'like', $like))
                    ->orWhereHas('dossier', function ($dq) use ($like) {
                        $dq->where('reference', 'like', $like)
                            ->orWhere('titre', 'like', $like);
                    })
                    ->orWhereHas('bonCommande', fn ($bcq) => $bcq->where('numero', 'like', $like));
            });
        }
        if (! $request->user()->isLab()) {
            if (! $request->user()->client_id) {
                return response()->json(['message' => 'Non autorisé'], 403);
            }
            $q->where('client_id', $request->user()->client_id);
        }

        return response()->json($q->get()->map(fn (BonLivraison $bl) => $this->listRow($bl))->values());
    }

    /** Ligne de la liste BLC : chantier, adresse de livraison, montant HT, centre, transmis par. */
    private function listRow(BonLivraison $bl): array
    {
        $row = $bl->toArray();
        $address = $bl->bonCommande?->quote?->deliveryAddress;
        $row['chantier'] = $bl->dossier?->site ? ['id' => $bl->dossier->site->id, 'name' => $bl->dossier->site->name] : null;
        $row['adresse_livraison'] = $address ? $address->labelFormatted() : ($bl->dossier?->site?->address ?: null);
        $row['montant_ht'] = round((float) $bl->lignes->sum(function ($l) {
            if ($l->montant_ht !== null) {
                return (float) $l->montant_ht;
            }

            return (float) ($l->bonCommandeLigne?->prix_unitaire_ht ?? 0) * (float) ($l->quantite_livree ?? 0);
        }), 2);
        $row['centre'] = $bl->centreGroup ? ['code' => $bl->centreGroup->code, 'name' => $bl->centreGroup->name] : null;
        $row['bonCommande'] = $bl->bonCommande ? ['id' => $bl->bonCommande->id, 'numero' => $bl->bonCommande->numero] : null;
        $row['transmis_par'] = $bl->createur ? ['id' => $bl->createur->id, 'name' => $bl->createur->name] : null;

        return $row;
    }

    public function show(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! AgencyAccess::userMayAccessBonLivraison($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $bonLivraison->load(['rapportBcs.versions' => fn ($q) => $q->latest('version_number')->limit(1)]);
        $formatted = $this->deliveryService->formatBonLivraison($bonLivraison);
        $formatted['rapport_bcs'] = $bonLivraison->rapportBcs->map(fn (RapportBC $r) => [
            'id'        => $r->id,
            'numero'    => $r->numero,
            'titre'     => $r->titre,
            'statut'    => $r->statut,
            'notes'     => $r->pivot->notes,
            'latest_version' => $r->versions->first() ? [
                'id'           => $r->versions->first()->id,
                'version_number' => $r->versions->first()->version_number,
            ] : null,
        ])->values()->all();

        return response()->json($formatted);
    }

    public function addRapport(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $request->user()->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if (! AgencyAccess::userMayAccessBonLivraison($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'rapport_bc_id' => 'required|integer|exists:rapport_bcs,id',
            'notes'         => 'sometimes|nullable|string|max:1000',
        ]);
        $rapport = RapportBC::findOrFail($data['rapport_bc_id']);
        $bonLivraison->rapportBcs()->syncWithoutDetaching([
            $rapport->id => ['notes' => $data['notes'] ?? null],
        ]);

        return response()->json(['message' => 'Rapport ajouté au BL.'], 200);
    }

    public function removeRapport(Request $request, BonLivraison $bonLivraison, RapportBC $rapportBC): JsonResponse
    {
        if (! $request->user()->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if (! AgencyAccess::userMayAccessBonLivraison($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $bonLivraison->rapportBcs()->detach($rapportBC->id);

        return response()->json(null, 204);
    }

    public function accuserReception(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! AgencyAccess::userMayAccessBonLivraison($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($bonLivraison->statut !== BonLivraison::STATUT_LIVRE) {
            return response()->json(['message' => 'Seul un BL livré peut être signé.'], 422);
        }
        $bonLivraison->update(['statut' => BonLivraison::STATUT_SIGNE]);

        return response()->json($this->deliveryService->formatBonLivraison($bonLivraison->fresh()));
    }

    public function update(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $request->user()->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if (! AgencyAccess::userMayAccessBonLivraison($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $data = $request->validate([
            'notes' => 'sometimes|nullable|string',
            'date_livraison' => 'sometimes|date',
            'contact_id' => 'sometimes|nullable|exists:client_contacts,id',
            'statut' => 'sometimes|string|in:'.BonLivraison::STATUT_BROUILLON.','.BonLivraison::STATUT_LIVRE.','.BonLivraison::STATUT_SIGNE,
            'lab_centre_group_id' => 'sometimes|nullable|integer|exists:lab_centre_groups,id',
            'lignes' => 'sometimes|array',
            'lignes.*.id' => 'required|integer|exists:bons_livraison_lignes,id',
            'lignes.*.quantite_livree' => 'required|numeric|min:0',
        ]);
        // Changement de statut : mêmes règles que les actions dédiées (validation admin, contrôle des quantités, stock).
        $statusChange = isset($data['statut']) && $data['statut'] !== $bonLivraison->statut ? $data['statut'] : null;
        if ($statusChange !== null) {
            if (! $request->user()->isLabAdmin()) {
                return response()->json(['message' => 'Seul l\'administrateur peut changer le statut d\'un BL.'], 403);
            }
            if ($statusChange === BonLivraison::STATUT_BROUILLON
                && \App\Models\StockMovement::query()->whereIn('bon_livraison_ligne_id', $bonLivraison->lignes()->pluck('id'))->exists()) {
                return response()->json(['message' => 'Ce BL a déjà sorti du stock : il ne peut pas repasser en brouillon.'], 422);
            }
            if ($bonLivraison->statut === BonLivraison::STATUT_BROUILLON) {
                $bonLivraison->load(['lignes.bonCommandeLigne']);
                $validationError = $this->deliveryService->validateLigneQuantities(
                    $bonLivraison,
                    $bonLivraison->lignes->map(fn (BonLivraisonLigne $l) => ['id' => $l->id, 'quantite_livree' => $l->quantite_livree])->all(),
                );
                if ($validationError !== null) {
                    return response()->json(['message' => $validationError], 422);
                }
            }
        }
        $scalarFields = ['notes', 'date_livraison', 'contact_id', 'statut', 'lab_centre_group_id'];
        if (count(array_intersect_key($data, array_flip($scalarFields))) > 0) {
            $u = array_intersect_key($data, array_flip($scalarFields));
            if ($u !== []) {
                $bonLivraison->update($u);
            }
        }
        $bonLivraison->refresh();
        if ($statusChange !== null && $statusChange !== BonLivraison::STATUT_BROUILLON) {
            app(\App\Services\StockService::class)->applyDelivery($bonLivraison, $request->user()->id);
        }
        ClientContactDocument::assertBelongsToClient($bonLivraison->contact_id, (int) $bonLivraison->client_id);
        if (! empty($data['lignes'])) {
            if ($bonLivraison->statut !== BonLivraison::STATUT_BROUILLON) {
                return response()->json(['message' => 'Seul un BL en brouillon peut modifier les quantités livrées.'], 422);
            }
            $validationError = $this->deliveryService->validateLigneQuantities($bonLivraison, $data['lignes']);
            if ($validationError !== null) {
                return response()->json(['message' => $validationError], 422);
            }
            foreach ($data['lignes'] as $row) {
                $lid = (int) $row['id'];
                $ligne = BonLivraisonLigne::query()
                    ->where('bon_livraison_id', $bonLivraison->id)
                    ->whereKey($lid)
                    ->first();
                if ($ligne) {
                    $ligne->update(['quantite_livree' => $row['quantite_livree']]);
                }
            }
        }

        return response()->json($this->deliveryService->formatBonLivraison($bonLivraison->fresh(), ['lignes', 'clientContact', 'bonCommande.quote']));
    }

    public function destroy(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $request->user()->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if (! AgencyAccess::userMayAccessBonLivraison($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($bonLivraison->statut !== BonLivraison::STATUT_BROUILLON) {
            return response()->json(['message' => 'Seul un BL en brouillon peut être supprimé.'], 422);
        }
        if (($bonLivraison->attachement_statut ?? BonLivraison::ATT_EN_COURS) !== BonLivraison::ATT_EN_COURS) {
            return response()->json(['message' => 'Cet attachement n\'est plus « En cours » : il ne peut pas être supprimé.'], 422);
        }

        $bonLivraison->delete();

        return response()->json(null, 204);
    }

    public function valider(Request $request, BonLivraison $bonLivraison): JsonResponse
    {
        if (! $request->user()->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if (! AgencyAccess::userMayAccessBonLivraison($request->user(), $bonLivraison)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($bonLivraison->statut !== BonLivraison::STATUT_BROUILLON) {
            return response()->json(['message' => 'Seul un BL en brouillon peut être validé.'], 422);
        }
        $bonLivraison->load(['lignes.bonCommandeLigne']);
        $validationError = $this->deliveryService->validateLigneQuantities(
            $bonLivraison,
            $bonLivraison->lignes
                ->map(fn (BonLivraisonLigne $ligne) => [
                    'id' => $ligne->id,
                    'quantite_livree' => $ligne->quantite_livree,
                ])
                ->all(),
        );
        if ($validationError !== null) {
            return response()->json(['message' => $validationError], 422);
        }
        $bonLivraison->update(['statut' => BonLivraison::STATUT_LIVRE]);
        // Sortie de stock des produits suivis livrés par ce BL.
        app(\App\Services\StockService::class)->applyDelivery($bonLivraison, $request->user()->id);

        return response()->json($this->deliveryService->formatBonLivraison($bonLivraison->fresh(), ['lignes', 'clientContact', 'bonCommande.quote']));
    }
}
