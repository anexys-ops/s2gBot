<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AccessGroup;
use App\Services\CircuitService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

/** Paramétrage des circuits de validation (rapports béton, rapports de mission). */
class CircuitController extends Controller
{
    public function __construct(private readonly CircuitService $circuit) {}

    /** GET /circuits/{module} — statuts, droits, groupes et transitions du circuit. */
    public function show(Request $request, string $module): JsonResponse
    {
        if (! $request->user()?->isInternal() && ! $request->user()?->isResponsable()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        return response()->json($this->reponse($request, $module));
    }

    /** PUT /circuits/{module} — enregistrer le circuit (administration du laboratoire et responsables). */
    public function update(Request $request, string $module): JsonResponse
    {
        if (! $this->peutParametrer($request)) {
            return response()->json(['message' => 'Le paramétrage des circuits est réservé à l’administration du laboratoire.'], 403);
        }
        $data = $request->validate([
            'statuts' => 'required|array|min:1|max:30',
            'statuts.*.code' => 'required|string|max:20|regex:/^[A-Za-z0-9_\-]+$/',
            'statuts.*.libelle' => 'nullable|string|max:80',
            'statuts.*.modification' => 'nullable|boolean',
            'statuts.*.modification_pv' => 'nullable|boolean',
            'statuts.*.impression' => 'nullable|boolean',
            'statuts.*.final' => 'nullable|boolean',
            'statuts.*.groupes_consultation' => 'nullable|array',
            'statuts.*.groupes_consultation.*' => 'integer|exists:access_groups,id',
            'statuts.*.groupes_traitement' => 'nullable|array',
            'statuts.*.groupes_traitement.*' => 'integer|exists:access_groups,id',
            'statuts.*.utilisateurs_traitement' => 'nullable|array',
            'statuts.*.utilisateurs_traitement.*' => 'integer|exists:users,id',
            'statuts.*.transitions' => 'nullable|array|max:30',
            'statuts.*.transitions.*.vers' => 'required|string|max:20',
            'statuts.*.transitions.*.groupes' => 'nullable|array',
            'statuts.*.transitions.*.groupes.*' => 'integer|exists:access_groups,id',
        ]);
        try {
            $this->circuit->enregistrer($module, $data['statuts']);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json($this->reponse($request, $module));
    }

    /** @return array<string, mixed> */
    private function reponse(Request $request, string $module): array
    {
        return [
            'module' => $module,
            'libelle' => CircuitService::MODULES[$module],
            'statuts' => $this->circuit->statuts($module),
            'parametre' => $this->circuit->parametre($module),
            'groupes' => AccessGroup::query()->orderBy('name')->get(['id', 'name'])->map(fn ($g) => ['id' => $g->id, 'name' => $g->name])->values(),
            'utilisateurs' => \App\Models\User::query()->whereIn('role', \App\Models\User::ROLES_INTERNAL)->orderBy('name')->get(['id', 'name'])
                ->map(fn ($u) => ['id' => $u->id, 'name' => $u->name])->values(),
            'peut_modifier' => $this->peutParametrer($request),
        ];
    }

    private function peutParametrer(Request $request): bool
    {
        $u = $request->user();

        return $u !== null && ($u->isLabAdmin() || $u->isResponsable());
    }
}
