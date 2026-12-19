<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BetonCommentaire;
use App\Models\BetonLieu;
use App\Models\BetonPv;
use App\Models\BetonPvCommentaire;
use App\Services\BetonCommentaireService;
use App\Services\BetonRapportService;
use App\Services\BetonService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

/** Module « Contrôle de béton » (lot A) : PV et éprouvettes, réception, liste d'écrasement. */
class BetonController extends Controller
{
    public function __construct(
        private readonly BetonService $beton,
        private readonly BetonCommentaireService $commentaires,
        private readonly BetonRapportService $rapports,
    ) {}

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

        return $this->guard($request, fn () => ['data' => $this->beton->list($data), 'admin' => (bool) $request->user()?->isLabAdmin()]);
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
        return $this->guard($request, function () use ($pv, $request) {
            $this->beton->delete($pv, $request->user());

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

    /** GET /beton/rapports — rapports par PV et par âge (séries entièrement validées). */
    public function rapportsIndex(Request $request): JsonResponse
    {
        $data = $request->validate($this->filtresPv() + ['statut' => 'nullable|in:emis,a_emettre']);

        return $this->guard($request, fn () => ['data' => $this->rapports->liste($data)]);
    }

    public function rapportShow(Request $request, BetonPvCommentaire $rapport): JsonResponse
    {
        return $this->guard($request, fn () => $this->rapports->detail($rapport));
    }

    /** PUT /beton/rapports/{rapport} — corriger le commentaire ou la date d'émission. */
    public function rapportUpdate(Request $request, BetonPvCommentaire $rapport): JsonResponse
    {
        $data = $request->validate(['texte' => 'sometimes|nullable|string|max:3000', 'date_emission' => 'sometimes|nullable|date']);

        return $this->guard($request, fn () => $this->rapports->detail($this->rapports->modifier($rapport, $data)));
    }

    public function rapportRegenerer(Request $request, BetonPvCommentaire $rapport): JsonResponse
    {
        return $this->guard($request, fn () => $this->rapports->detail($this->rapports->regenerer($rapport)));
    }

    /** POST /beton/rapports/{rapport}/emettre — marquer le rapport émis (ou le rouvrir avec emis=false). */
    public function rapportEmettre(Request $request, BetonPvCommentaire $rapport): JsonResponse
    {
        $data = $request->validate(['emis' => 'nullable|boolean']);

        return $this->guard($request, fn () => $this->rapports->detail($this->rapports->emettre($rapport, $request->user(), (bool) ($data['emis'] ?? true))));
    }

    /** GET /beton/recap — tableau récapitulatif des résultats d'écrasement. */
    public function recap(Request $request): JsonResponse
    {
        $data = $request->validate($this->filtresPv());

        return $this->guard($request, fn () => $this->rapports->recap($data));
    }

    /** GET /beton/lieux-prelevement — PV d'un client / projet avec date, lieu et immeuble. */
    public function lieuxPrelevement(Request $request): JsonResponse
    {
        $data = $request->validate($this->filtresPv());

        return $this->guard($request, fn () => ['data' => $this->rapports->lieux($data)]);
    }

    /** @return array<string, mixed> */
    private function filtresPv(): array
    {
        return [
            'client_id' => 'nullable|integer',
            'site_id' => 'nullable|integer',
            'type_essai' => ['nullable', Rule::in(BetonPv::TYPES)],
            'type_prelevement' => 'nullable|string|max:60',
            'entreprise' => 'nullable|string|max:160',
            'du' => 'nullable|date',
            'au' => 'nullable|date',
            'numero' => 'nullable|string|max:60',
        ];
    }

    /** GET /beton/commentaires — paramétrage des commentaires automatiques. */
    public function commentairesIndex(Request $request): JsonResponse
    {
        $data = $request->validate(['type_controle' => ['nullable', Rule::in(array_keys(BetonCommentaire::TYPES))]]);

        return $this->guard($request, fn () => ['data' => $this->commentaires->commentaires($data), 'peut_modifier' => $this->beton->mayConfigure($request->user())]);
    }

    public function commentaireStore(Request $request): JsonResponse
    {
        $data = $this->validateCommentaire($request, null);

        return $this->guardConfig($request, fn () => $this->commentaires->saveCommentaire(null, $data), 201);
    }

    public function commentaireUpdate(Request $request, BetonCommentaire $commentaire): JsonResponse
    {
        $data = $this->validateCommentaire($request, $commentaire);

        return $this->guardConfig($request, fn () => $this->commentaires->saveCommentaire($commentaire, $data));
    }

    public function commentaireDestroy(Request $request, BetonCommentaire $commentaire): JsonResponse
    {
        return $this->guardConfig($request, function () use ($commentaire) {
            $commentaire->delete();

            return ['ok' => true];
        });
    }

    /** GET /beton/lieux — lieux de prélèvement proposés à la saisie du PV. */
    public function lieuxIndex(Request $request): JsonResponse
    {
        return $this->guard($request, fn () => ['data' => $this->commentaires->lieux(), 'peut_modifier' => $this->beton->mayConfigure($request->user())]);
    }

    public function lieuStore(Request $request): JsonResponse
    {
        $data = $this->validateLieu($request, null);

        return $this->guardConfig($request, fn () => $this->commentaires->saveLieu(null, $data), 201);
    }

    public function lieuUpdate(Request $request, BetonLieu $lieu): JsonResponse
    {
        $data = $this->validateLieu($request, $lieu);

        return $this->guardConfig($request, fn () => $this->commentaires->saveLieu($lieu, $data));
    }

    public function lieuDestroy(Request $request, BetonLieu $lieu): JsonResponse
    {
        return $this->guardConfig($request, function () use ($lieu) {
            $lieu->delete();

            return ['ok' => true];
        });
    }

    /** @return array<string, mixed> */
    private function validateCommentaire(Request $request, ?BetonCommentaire $c): array
    {
        return $request->validate([
            'code' => ['required', 'string', 'max:60', Rule::unique('beton_commentaires', 'code')->ignore($c?->id)],
            'libelle' => 'required|string|max:2000',
            'type_controle' => ['required', Rule::in(array_keys(BetonCommentaire::TYPES))],
            'classe_beton' => 'nullable|string|max:40',
            'age_valeur' => 'nullable|integer|min:0|max:9999',
            'age_unite' => 'nullable|in:J,H,j,h',
            'valeur_min' => 'nullable|numeric|min:0|max:999999',
            'valeur_max' => 'nullable|numeric|min:0|max:999999',
            'position' => 'nullable|string|max:20',
            'actif' => 'nullable|boolean',
        ]);
    }

    /** @return array<string, mixed> */
    private function validateLieu(Request $request, ?BetonLieu $lieu): array
    {
        return $request->validate([
            'libelle' => ['required', 'string', 'max:160', Rule::unique('beton_lieux', 'libelle')->ignore($lieu?->id)],
            'actif' => 'nullable|boolean',
        ]);
    }

    private function guardConfig(Request $request, callable $fn, int $status = 200): JsonResponse
    {
        if (! $this->beton->mayConfigure($request->user())) {
            return response()->json(['message' => 'Le paramétrage du béton est réservé à l’administration du laboratoire.'], 403);
        }

        return $this->guard($request, $fn, $status);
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
            'rapport_infos' => 'nullable|array',
            'rapport_infos.*' => 'nullable|string|max:160',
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
