<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ProctorPv;
use App\Services\ProctorService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

/** Module « Essai Proctor » : PV, pesées des échantillons, courbe, optimum, rapport. */
class ProctorController extends Controller
{
    public function __construct(private readonly ProctorService $proctor) {}

    public function options(Request $request): JsonResponse
    {
        return $this->guard($request, fn () => $this->proctor->options());
    }

    /** GET /proctor/pvs — liste des essais (filtres client, chantier, dossier, norme, type, dates, référence). */
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'client_id' => 'nullable|integer', 'site_id' => 'nullable|integer', 'dossier_id' => 'nullable|integer', 'lab_centre_group_id' => 'nullable|integer',
            'norme' => ['nullable', Rule::in(array_keys(ProctorPv::NORMES))], 'type_proctor' => ['nullable', Rule::in(array_keys(ProctorPv::TYPES))],
            'du' => 'nullable|date', 'au' => 'nullable|date', 'numero' => 'nullable|string|max:80',
        ]);

        return $this->guard($request, fn () => ['data' => $this->proctor->list($data), 'admin' => (bool) $request->user()?->isLabAdmin()]);
    }

    public function show(Request $request, ProctorPv $pv): JsonResponse
    {
        return $this->guard($request, fn () => $this->proctor->detail($pv));
    }

    /** GET /proctor/pvs/{pv}/resultat — optimum Proctor, pour l'essai de compactage. */
    public function resultat(Request $request, ProctorPv $pv): JsonResponse
    {
        return $this->guard($request, fn () => $this->proctor->resultat($pv));
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->valider($request, null);

        return $this->guard($request, fn () => $this->proctor->detail($this->proctor->save(null, $data, $request->user())), 201);
    }

    public function update(Request $request, ProctorPv $pv): JsonResponse
    {
        $data = $this->valider($request, $pv);

        return $this->guard($request, fn () => $this->proctor->detail($this->proctor->save($pv, $data, $request->user())));
    }

    public function destroy(Request $request, ProctorPv $pv): JsonResponse
    {
        return $this->guard($request, function () use ($pv) {
            $pv->forceDelete();

            return ['ok' => true];
        });
    }

    /** @return array<string, mixed> */
    private function valider(Request $request, ?ProctorPv $pv): array
    {
        $oblig = $pv ? ['sometimes', 'required'] : ['required'];

        return $request->validate([
            'reference_labo' => ['nullable', 'string', 'max:60', Rule::unique('proctor_pvs', 'reference_labo')->ignore($pv?->id)],
            'reference_rapport' => 'nullable|string|max:80',
            'norme' => [$pv ? 'sometimes' : 'required', Rule::in(array_keys(ProctorPv::NORMES))],
            'type_proctor' => [$pv ? 'sometimes' : 'required', Rule::in(array_keys(ProctorPv::TYPES))],
            // Obligatoires à la création ; en modification, dès que le champ est envoyé.
            'client_id' => [...$oblig, 'integer', 'exists:clients,id'],
            'site_id' => [...$oblig, 'integer', 'exists:sites,id'],
            'dossier_id' => 'nullable|integer|exists:dossiers,id',
            'lab_centre_group_id' => [...$oblig, 'integer', 'exists:lab_centre_groups,id'],
            'technicien_id' => [...$oblig, 'integer', 'exists:users,id'],
            'date_prelevement' => [...$oblig, 'date'], 'date_reception' => [...$oblig, 'date'], 'date_essai' => 'nullable|date', 'date_emission' => 'nullable|date',
            'lieu_prelevement' => [...$oblig, 'string', 'max:255'],
            'profondeur' => 'nullable|string|max:60',
            'nature_materiau' => 'nullable|string|max:160', 'couleur' => 'nullable|string|max:80', 'etat_reception' => 'nullable|string|max:160',
            'preleve_par' => ['nullable', Rule::in(array_keys(ProctorPv::PRELEVE_PAR))], 'preleve_par_autre' => 'nullable|string|max:120',
            'designation_materiau' => 'nullable|string|max:255', 'provenance' => 'nullable|string|max:255', 'destination' => 'nullable|string|max:255',
            'refus' => 'nullable|array', 'refus.*' => 'nullable|string|max:40',
            'ps' => 'nullable|numeric|min:1|max:5', 'dmax' => 'nullable|string|max:40',
            'type_ps' => 'nullable|in:estime,mesure', 'dame' => 'nullable|in:A,B,C', 'moule' => 'nullable|in:A,B,C',
            'courbe_type' => 'nullable|integer|in:1,2',
            'masse_volumique_corrigee' => 'nullable|numeric|min:0|max:10', 'teneur_eau_corrigee' => 'nullable|numeric|min:0|max:100',
            'commentaire' => 'nullable|string|max:3000',
            'notes' => 'nullable|string|max:2000',
            'echantillons' => 'sometimes|array|max:30',
            'echantillons.*.mesures' => 'nullable|array',
            'echantillons.*.mesures.*' => 'nullable|numeric|min:0',
        ], [], [
            'client_id' => 'client', 'site_id' => 'chantier', 'lab_centre_group_id' => 'centre', 'technicien_id' => 'technicien',
            'date_prelevement' => 'date de prélèvement', 'date_reception' => 'date de réception', 'lieu_prelevement' => 'lieu de prélèvement',
        ]);
    }

    private function guard(Request $request, callable $fn, int $status = 200): JsonResponse
    {
        if (! $this->proctor->mayAccess($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        try {
            return response()->json($fn(), $status);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }
}
