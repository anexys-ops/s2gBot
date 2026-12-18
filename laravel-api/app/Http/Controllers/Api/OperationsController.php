<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BonCommande;
use App\Models\BonLivraison;
use App\Models\BonLivraisonLigne;
use App\Models\DocumentSequence;
use App\Services\DocumentSequenceService;
use App\Services\OperationsService;
use App\Support\ClientFilialeResolver;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Fenêtre Opérations (Planification) : suivi des jalons planifiés et transformation en BLC. */
class OperationsController extends Controller
{
    public function __construct(
        private readonly OperationsService $operations,
        private readonly DocumentSequenceService $sequences,
    ) {}

    public function index(Request $request): JsonResponse
    {
        if (! $request->user()?->isLab()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'client_id' => 'nullable|integer',
            'date_from' => 'nullable|date',
            'date_to'   => 'nullable|date',
            'search'    => 'nullable|string|max:120',
        ]);

        $rows = $this->operations->list($data);

        return response()->json([
            'data'   => $rows->values(),
            'counts' => [
                OperationsService::ETAT_EXECUTE  => $rows->where('etat', OperationsService::ETAT_EXECUTE)->count(),
                OperationsService::ETAT_EN_COURS => $rows->where('etat', OperationsService::ETAT_EN_COURS)->count(),
                OperationsService::ETAT_CLOTURE  => $rows->where('etat', OperationsService::ETAT_CLOTURE)->count(),
            ],
        ]);
    }

    /**
     * POST /operations/blc — regroupe plusieurs jalons exécutés (tâches validées, référence
     * rapport générée, rapport joint) d'un même bon de commande dans un seul BLC.
     */
    public function transformerEnBlc(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || ! ($user->isLabAdmin() || $user->isResponsable())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'keys'   => 'required|array|min:1',
            'keys.*' => 'required|string|max:120',
        ]);

        $bcIds = collect($data['keys'])->map(fn (string $k) => (int) explode('|', $k)[0])->unique();
        if ($bcIds->count() > 1) {
            return response()->json(['message' => 'Les jalons sélectionnés doivent appartenir au même bon de commande.'], 422);
        }
        $bc = BonCommande::query()->with(['quote', 'dossier.site'])->find($bcIds->first());
        if (! $bc) {
            return response()->json(['message' => 'Bon de commande introuvable.'], 422);
        }

        $rows = $this->operations->list(['client_id' => $bc->client_id])->keyBy('key');
        $selected = [];
        $errors = [];
        foreach (array_unique($data['keys']) as $key) {
            $row = $rows->get($key);
            if (! $row) {
                $errors[] = "Jalon introuvable ($key).";

                continue;
            }
            if ($row['etat'] === OperationsService::ETAT_CLOTURE) {
                $errors[] = "« {$row['jalon']['label']} » est déjà dans le BLC {$row['bon_livraison']['numero']}.";

                continue;
            }
            if (! $row['blc_ready']) {
                $errors[] = "« {$row['jalon']['label']} » : ".implode(', ', $row['blc_blockers']).'.';

                continue;
            }
            $selected[] = $row;
        }
        if ($errors !== []) {
            return response()->json(['message' => implode(' ', $errors), 'errors' => $errors], 422);
        }

        $bl = DB::transaction(function () use ($bc, $selected, $user) {
            $filialeCode = $bc->quote
                ? ClientFilialeResolver::codeForQuote($bc->quote)
                : ClientFilialeResolver::codeForSite($bc->dossier?->site);

            $bl = BonLivraison::query()->create([
                'numero'              => $this->sequences->next(DocumentSequence::TYPE_BON_LIVRAISON, $filialeCode),
                'bon_commande_id'     => $bc->id,
                'dossier_id'          => $bc->dossier_id,
                'lab_centre_group_id' => $bc->lab_centre_group_id,
                'client_id'           => $bc->client_id,
                'contact_id'          => $bc->contact_id,
                'statut'              => BonLivraison::STATUT_BROUILLON,
                'date_livraison'      => now()->toDateString(),
                'created_by'          => $user->id,
            ]);

            $billed = [];
            foreach ($selected as $row) {
                $jalonKey = $row['jalon_key'];
                // Deux opérations du même jalon dans ce BLC : la seconde ne refacture pas le jalon.
                $quantite = $row['quantite'] !== null ? max(0, (float) $row['quantite'] - ($billed[$jalonKey]['quantite'] ?? 0)) : null;
                $montant = $row['montant_ht'] !== null ? max(0, (float) $row['montant_ht'] - ($billed[$jalonKey]['montant_ht'] ?? 0)) : null;
                $billed[$jalonKey] = [
                    'quantite' => ($billed[$jalonKey]['quantite'] ?? 0) + (float) $quantite,
                    'montant_ht' => ($billed[$jalonKey]['montant_ht'] ?? 0) + (float) $montant,
                ];
                $bcLigneId = str_starts_with($jalonKey, 'l:') ? (int) substr($jalonKey, 2) : null;
                BonLivraisonLigne::query()->create([
                    'bon_livraison_id'      => $bl->id,
                    'bon_commande_id'       => $bc->id,
                    'bon_commande_ligne_id' => $bcLigneId,
                    'rapport_bc_id'         => $row['rapport']['id'],
                    'jalon_key'             => $jalonKey,
                    'libelle'               => $row['jalon']['label'],
                    'reference'             => $row['reference_rapport'],
                    'quantite_livree'       => $quantite,
                    'unite'                 => $row['unite'],
                    'montant_ht'            => $montant,
                ]);
                $bl->rapportBcs()->syncWithoutDetaching([$row['rapport']['id'] => ['notes' => null]]);
            }

            return $bl;
        });

        return response()->json($bl->load('lignes'), 201);
    }
}
