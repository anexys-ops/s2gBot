<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BetonPv;
use App\Services\BetonService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

/** Module « Contrôle de béton » (lot A) : PV et éprouvettes, réception, liste d'écrasement. */
class BetonController extends Controller
{
    public function __construct(private readonly BetonService $beton) {}

    public function options(Request $request): JsonResponse
    {
        return $this->guard($request, fn () => $this->beton->options());
    }

    /** GET /beton/pvs — liste des PV (filtres client, chantier, dates de prélèvement ou de réception, n° PV). */
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'client_id' => 'nullable|integer',
            'site_id' => 'nullable|integer',
            'du' => 'nullable|date',
            'au' => 'nullable|date',
            'reception_du' => 'nullable|date',
            'reception_au' => 'nullable|date',
            'numero' => 'nullable|string|max:60',
        ]);

        return $this->guard($request, fn () => ['data' => $this->beton->list($data)]);
    }

    public function show(Request $request, BetonPv $pv): JsonResponse
    {
        return $this->guard($request, fn () => $this->beton->detail($pv));
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validatePv($request, null);

        return $this->guard($request, fn () => $this->beton->detail($this->beton->save(null, $data, $request->user())), 201);
    }

    public function update(Request $request, BetonPv $pv): JsonResponse
    {
        $data = $this->validatePv($request, $pv);

        return $this->guard($request, fn () => $this->beton->detail($this->beton->save($pv, $data, $request->user())));
    }

    /** PUT /beton/pvs/{pv}/reception — modifier la date de réception. */
    public function reception(Request $request, BetonPv $pv): JsonResponse
    {
        $data = $request->validate(['date_reception' => 'nullable|date']);

        return $this->guard($request, fn () => $this->beton->detail($this->beton->updateReception($pv, $data['date_reception'] ?? null)));
    }

    public function destroy(Request $request, BetonPv $pv): JsonResponse
    {
        return $this->guard($request, function () use ($pv) {
            $this->beton->delete($pv);

            return ['ok' => true];
        });
    }

    /** GET /beton/ecrasement — éprouvettes à écraser (par défaut : date d'essai = aujourd'hui, non validées). */
    public function ecrasement(Request $request): JsonResponse
    {
        $data = $request->validate([
            'type_essai' => ['nullable', Rule::in(BetonPv::TYPES)],
            'date' => 'nullable|date',
            'du' => 'nullable|date',
            'au' => 'nullable|date',
            'lab_centre_group_id' => 'nullable|integer',
            'retards' => 'nullable|boolean',
            'historique' => 'nullable|boolean',
        ]);

        return $this->guard($request, fn () => ['data' => $this->beton->ecrasement($data)]);
    }

    /** POST /beton/ecrasement — enregistrer (valider=false) ou valider les résultats de plusieurs éprouvettes. */
    public function saisir(Request $request): JsonResponse
    {
        $rules = ['valider' => 'nullable|boolean', 'eprouvettes' => 'required|array|min:1', 'eprouvettes.*.id' => 'required|integer'];
        foreach (\App\Models\BetonEprouvette::MESURES as $k) {
            $rules["eprouvettes.*.$k"] = 'nullable|numeric|min:0';
        }
        foreach (['etat_surface', 'type_rupture', 'etat_humidite'] as $k) {
            $rules["eprouvettes.*.$k"] = 'nullable|string|max:60';
        }
        $data = $request->validate($rules);

        return $this->guard($request, fn () => $this->beton->saisirResultats($data['eprouvettes'], (bool) ($data['valider'] ?? false), $request->user()));
    }

    /** @return array<string, mixed> */
    private function validatePv(Request $request, ?BetonPv $pv): array
    {
        return $request->validate([
            'numero_pv' => ['required', 'string', 'max:60', Rule::unique('beton_pvs', 'numero_pv')->ignore($pv?->id)],
            'type_essai' => ['required', Rule::in(BetonPv::TYPES)],
            'type_prelevement' => 'nullable|string|max:60',
            'client_id' => 'nullable|integer|exists:clients,id',
            'site_id' => 'nullable|integer|exists:sites,id',
            'dossier_id' => 'nullable|integer|exists:dossiers,id',
            'bon_commande_id' => 'nullable|integer|exists:bons_commande,id',
            'lab_centre_group_id' => 'nullable|integer|exists:lab_centre_groups,id',
            'technicien_id' => 'nullable|integer|exists:users,id',
            'entreprise' => 'nullable|string|max:160',
            'classe_beton' => 'nullable|string|max:40',
            'dimension_nominale' => 'nullable|string|max:40',
            'date_prelevement' => 'required|date',
            'heure_coulage' => 'nullable|date_format:H:i',
            'date_reception' => 'nullable|date',
            'lieu' => 'nullable|string|max:255',
            'immeuble' => 'nullable|string|max:160',
            'temperature_beton' => 'nullable|numeric',
            'temperature_ambiante' => 'nullable|numeric',
            'affaissement' => 'nullable|numeric',
            'notes' => 'nullable|string|max:2000',
            'eprouvettes' => 'required|array|min:1|max:60',
            'eprouvettes.*.age_valeur' => 'required|integer|min:0|max:9999',
            'eprouvettes.*.age_unite' => 'nullable|in:J,H,j,h',
        ]);
    }

    private function guard(Request $request, callable $fn, int $status = 200): JsonResponse
    {
        if (! $this->beton->mayAccess($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        try {
            return response()->json($fn(), $status);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }
}
