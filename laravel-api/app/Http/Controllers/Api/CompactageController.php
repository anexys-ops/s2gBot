<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CompactageCommentaire;
use App\Models\CompactagePv;
use App\Services\CompactageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

/** Module « Essai de compactage » : PV, points, rapports par onglet, circuit de validation, commentaires types. */
class CompactageController extends Controller
{
    public function __construct(private readonly CompactageService $compactage) {}

    public function options(Request $request): JsonResponse
    {
        return $this->guard($request, fn () => $this->compactage->options($request->user()));
    }

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate($this->filtres());

        return $this->guard($request, fn () => ['data' => $this->compactage->list($data + ['_user' => $request->user()])]);
    }

    /** GET /compactage/rapports — rapports par onglet (à traiter, en cours, clôturés) avec le filtre de statuts de l'onglet. */
    public function rapports(Request $request): JsonResponse
    {
        $data = $request->validate($this->filtres() + ['onglet' => 'nullable|in:a_traiter,en_cours,clotures', 'statut' => 'nullable|string|max:20']);

        return $this->guard($request, fn () => $this->compactage->rapports($data, $request->user()));
    }

    /** POST /compactage/rapports/suivant — validation en lot : chaque rapport sélectionné passe au statut suivant. */
    public function suivant(Request $request): JsonResponse
    {
        $data = $request->validate(['ids' => 'required|array|min:1|max:200', 'ids.*' => 'integer']);

        return $this->guard($request, fn () => $this->compactage->passerAuSuivant($data['ids'], $request->user()));
    }

    public function show(Request $request, CompactagePv $pv): JsonResponse
    {
        return $this->guard($request, fn () => $this->compactage->detail($pv, $request->user()));
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->valider($request, null);

        return $this->guard($request, fn () => $this->compactage->detail($this->compactage->save(null, $data, $request->user()), $request->user()), 201);
    }

    public function update(Request $request, CompactagePv $pv): JsonResponse
    {
        $data = $this->valider($request, $pv);

        return $this->guard($request, fn () => $this->compactage->detail($this->compactage->save($pv, $data, $request->user()), $request->user()));
    }

    public function statut(Request $request, CompactagePv $pv): JsonResponse
    {
        $data = $request->validate(['vers' => 'required|string|max:20', 'note' => 'nullable|string|max:500']);

        return $this->guard($request, fn () => $this->compactage->detail(
            $this->compactage->changerStatut($pv, $request->user(), $data['vers'], $data['note'] ?? null), $request->user()));
    }

    public function destroy(Request $request, CompactagePv $pv): JsonResponse
    {
        return $this->guard($request, function () use ($pv, $request) {
            $this->compactage->delete($pv, $request->user());

            return ['ok' => true];
        });
    }

    public function commentaires(Request $request): JsonResponse
    {
        return $this->guard($request, fn () => ['data' => $this->compactage->commentaires()]);
    }

    public function commentaireUpdate(Request $request, CompactageCommentaire $commentaire): JsonResponse
    {
        $data = $request->validate(['libelle' => 'required|string|max:500', 'actif' => 'nullable|boolean']);
        $user = $request->user();
        if (! $user || ! ($user->isLabAdmin() || $user->isResponsable())) {
            return response()->json(['message' => 'Le paramétrage du compactage est réservé à l’administration du laboratoire.'], 403);
        }
        $commentaire->update(['libelle' => trim($data['libelle']), 'actif' => (bool) ($data['actif'] ?? true)]);

        return response()->json(['id' => $commentaire->id, 'code' => $commentaire->code, 'libelle' => $commentaire->libelle, 'actif' => $commentaire->actif]);
    }

    /** @return array<string, mixed> */
    private function filtres(): array
    {
        return ['client_id' => 'nullable|integer', 'site_id' => 'nullable|integer', 'lab_centre_group_id' => 'nullable|integer', 'proctor_pv_id' => 'nullable|integer',
            'du' => 'nullable|date', 'au' => 'nullable|date', 'numero' => 'nullable|string|max:80'];
    }

    /** @return array<string, mixed> */
    private function valider(Request $request, ?CompactagePv $pv): array
    {
        $requis = $pv ? 'sometimes|required' : 'required';

        return $request->validate([
            'numero_pv' => [$pv ? 'sometimes' : 'required', 'required', 'string', 'max:60', Rule::unique('compactage_pvs', 'numero_pv')->ignore($pv?->id)],
            'date_prelevement' => $requis.'|date',
            'date_emission' => 'nullable|date',
            'situation' => $requis.'|string|max:500',
            'client_id' => $requis.'|integer|exists:clients,id',
            'site_id' => $requis.'|integer|exists:sites,id',
            'dossier_id' => 'nullable|integer|exists:dossiers,id',
            'entreprise' => 'nullable|string|max:160',
            'technicien_id' => $requis.'|integer|exists:users,id',
            'lab_centre_group_id' => $requis.'|integer|exists:lab_centre_groups,id',
            'proctor_pv_id' => $requis.'|integer|exists:proctor_pvs,id',
            'notes' => 'nullable|string|max:2000',
            'compactage_commentaire_id' => 'nullable|integer|exists:compactage_commentaires,id',
            'points_commentaire' => 'nullable|array|max:60',
            'points_commentaire.*' => 'string|max:10',
            'commentaire' => 'nullable|string|max:3000',
            'points' => 'sometimes|array|max:60',
            'points.*.point_implantation' => 'nullable|string|max:160',
            'points.*.implantation' => 'nullable|string|max:255',
            'points.*.nature' => 'nullable|string|max:160',
            'points.*.mesures' => 'nullable|array',
            'points.*.mesures.*' => 'nullable|numeric|min:0',
        ], [], ['numero_pv' => 'numéro PV', 'date_prelevement' => 'date de prélèvement', 'situation' => 'situation de l’essai', 'client_id' => 'client',
            'site_id' => 'chantier', 'technicien_id' => 'technicien', 'lab_centre_group_id' => 'centre', 'proctor_pv_id' => 'Proctor de référence']);
    }

    private function guard(Request $request, callable $fn, int $status = 200): JsonResponse
    {
        if (! $this->compactage->mayAccess($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        try {
            return response()->json($fn(), $status);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }
}
