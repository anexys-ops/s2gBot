<?php

namespace App\Http\Controllers\Api;

use App\Support\ListQuery;
use App\Http\Controllers\Controller;
use App\Models\Client;
use App\Support\AgencyAccess;
use App\Support\ClientListEnrichment;
use App\Support\PermissionCatalog;
use App\Services\DocumentActivityLogger;
use App\Support\ClientPortalAccess;
use App\Support\ClientPortalCatalog;
use App\Support\CurrencyCode;
use Illuminate\Validation\Rule;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ClientController extends Controller
{
    private const CLIENT_AUDIT_FIELDS = [
        'name', 'email', 'phone', 'whatsapp', 'siret', 'ice', 'ca_annuel_tva_regime', 'rc', 'city', 'address',
        'commercial_id', 'portal_modules', 'currency_code',
    ];

    public function __construct(private DocumentActivityLogger $documentActivity) {}

    private const REFERENT_RELATIONS = [
        'commercial:id,name,email',
        'responsableTechnique:id,name,email',
        'responsableFacturation:id,name,email',
        'responsableRecouvrement:id,name,email',
    ];

    public function index(Request $request): JsonResponse
    {
        $user  = $request->user();
        // « light » : listes déroulantes — colonnes d'identification seules, sans relations.
        $light = $request->boolean('light');
        $query = $light
            ? Client::query()->select(['clients.id', 'clients.name', 'clients.city', 'clients.email', 'clients.ice', 'clients.ca_annuel_tva_regime'])
            : Client::query()->with([
                'sites',
                ...self::REFERENT_RELATIONS,
            ]);

        if ($user->isClient() || $user->isSiteContact()) {
            $query->where('id', $user->client_id);
        } else {
            AgencyAccess::applyClientScope($query, $user);
        }

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', '%'.$search.'%')
                    ->orWhere('email', 'like', '%'.$search.'%')
                    ->orWhere('phone', 'like', '%'.$search.'%')
                    ->orWhere('whatsapp', 'like', '%'.$search.'%')
                    ->orWhere('siret', 'like', '%'.$search.'%')
                    ->orWhere('ice', 'like', '%'.$search.'%')
                    ->orWhere('rc', 'like', '%'.$search.'%')
                    ->orWhere('city', 'like', '%'.$search.'%');
            });
        }

        // Filtre par commercial S2G (pour la vue carte)
        if ($commercialId = $request->query('commercial_id')) {
            $query->where('commercial_id', $commercialId);
        }

        // Seulement les clients avec GPS (pour la carte)
        if ($request->boolean('with_gps')) {
            $query->whereNotNull('lat')->whereNotNull('lng');
        }

        $this->applyViewFilter($query, $request->query('view'));

        ListQuery::filter($query, $request, null);
        // Sans « sort » (listes déroulantes) : ordre alphabétique historique.
        ListQuery::sort($query, $request, [
            'nom' => 'clients.name',
            'created_at' => 'clients.created_at',
            'numero' => 'clients.prolab_code',
        ], $request->filled('sort') ? ListQuery::DEFAULT_SORT : 'nom');

        if ($light) {
            if ($request->filled('ids')) {
                $query->whereIn('clients.id', array_map('intval', explode(',', (string) $request->query('ids'))));
            }
            if ($request->filled('limit')) {
                $query->limit(min(100, max(1, (int) $request->query('limit'))));
            }

            return response()->json($query->get()->makeHidden($query->getModel()->getAppends()));
        }

        if ($request->has('page') || $request->has('per_page')) {
            $perPage = (int) $request->query('per_page', 25);
            $perPage = min(100, max(1, $perPage));

            $paginator = $query->paginate($perPage);
            ClientListEnrichment::enrich($paginator->getCollection());

            return response()->json($paginator);
        }

        $clients = $query->get();
        ClientListEnrichment::enrich($clients);

        return response()->json($clients);
    }

    public function store(Request $request): JsonResponse
    {
        $u = $request->user();
        if (! $u->isLabAdmin() && ! $u->hasCapability(PermissionCatalog::CLIENTS_WRITE)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $validated = $request->validate($this->rules());
        $client    = Client::create($validated);
        $this->documentActivity->clientCreated($request->user(), $client);

        return response()->json($client->load(['sites', ...self::REFERENT_RELATIONS]), 201);
    }

    public function show(Request $request, Client $client): JsonResponse
    {
        $user = $request->user();
        if (($user->isClient() || $user->isSiteContact()) && $client->id !== $user->client_id) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($user->isInternal() && ! AgencyAccess::userMayAccessClient($user, $client)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        return response()->json($client->load([
            'sites.agency',
            'agencies',
            'visibleLabAgencies:id,name,code,is_siege',
            'addresses',
            'contacts',
            ...self::REFERENT_RELATIONS,
        ]));
    }

    public function update(Request $request, Client $client): JsonResponse
    {
        $u = $request->user();
        if (! $u->isLabAdmin() && ! $u->hasCapability(PermissionCatalog::CLIENTS_WRITE)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $validated = $request->validate($this->rules(sometimes: true));
        $before = $client->only(self::CLIENT_AUDIT_FIELDS);
        $client->update($validated);
        $fresh = $client->fresh();
        $this->documentActivity->clientUpdated($request->user(), $fresh, $before);

        return response()->json($fresh->load(['sites', ...self::REFERENT_RELATIONS]));
    }

    public function destroy(Request $request, Client $client): JsonResponse
    {
        if (! $request->user()->isLabAdmin()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $this->documentActivity->clientDeleted($request->user(), $client);
        $client->delete();

        return response()->json(null, 204);
    }

    /**
     * Agences labo autorisées à voir ce client (vide = toutes les agences).
     */
    public function syncLabAgencies(Request $request, Client $client): JsonResponse
    {
        if (! $request->user()->isLabAdmin()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $validated = $request->validate([
            'lab_agency_ids' => 'nullable|array',
            'lab_agency_ids.*' => 'integer|exists:agencies,id',
        ]);

        $ids = array_map('intval', $validated['lab_agency_ids'] ?? []);
        $allowed = \App\Models\Agency::query()
            ->whereNull('client_id')
            ->whereIn('id', $ids)
            ->pluck('id')
            ->all();

        $client->visibleLabAgencies()->sync($allowed);

        return response()->json($client->fresh()->load('visibleLabAgencies:id,name,code,is_siege'));
    }

    /**
     * Catalogue des modules portail client (libellés pour l’admin).
     */
    public function portalCatalog(): JsonResponse
    {
        return response()->json([
            'modules' => collect(ClientPortalCatalog::labels())
                ->map(fn (string $label, string $key) => ['key' => $key, 'label' => $label])
                ->values(),
            'defaults' => ClientPortalCatalog::defaults(),
        ]);
    }

    /**
     * Modules portail activés pour un client (checkboxes admin).
     */
    public function syncPortalModules(Request $request, Client $client): JsonResponse
    {
        if (! $request->user()->isLabAdmin()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $validated = $request->validate([
            'portal_modules' => 'required|array',
            'portal_modules.*' => 'string|in:'.implode(',', ClientPortalCatalog::keys()),
        ]);

        $client = ClientPortalAccess::syncClientModules($client, $validated['portal_modules']);

        return response()->json([
            'portal_modules' => ClientPortalCatalog::normalize($client->portal_modules),
        ]);
    }

    // ----------------------------------------------------------------
    // Helpers
    // ----------------------------------------------------------------

    /**
     * @param  \Illuminate\Database\Eloquent\Builder<Client>  $query
     */
    private function applyViewFilter($query, mixed $view): void
    {
        $view = is_string($view) ? trim($view) : '';

        match ($view) {
            'with_siret' => $query->whereNotNull('siret')->where('siret', '!=', ''),
            'with_ice' => $query->whereNotNull('ice')->where('ice', '!=', ''),
            'missing_email' => $query->where(function ($q) {
                $q->whereNull('email')->orWhere('email', '=', '');
            }),
            'missing_phone' => $query->where(function ($q) {
                $q->whereNull('phone')->orWhere('phone', '=', '');
            }),
            'missing_ice' => $query->where(function ($q) {
                $q->whereNull('ice')->orWhere('ice', '=', '');
            }),
            default => null,
        };
    }

    private function rules(bool $sometimes = false): array
    {
        $p = $sometimes ? 'sometimes|' : '';

        return [
            'name'                        => $p.'required|string|max:255',
            'address'                     => 'nullable|string',
            'city'                        => 'nullable|string|max:128',
            'postal_code'                 => 'nullable|string|max:16',
            'country'                     => 'nullable|string|max:4',
            'currency_code'               => ['nullable', 'string', 'size:3', Rule::in(array_keys(CurrencyCode::labels()))],
            'email'                       => 'nullable|email',
            'phone'                       => 'nullable|string|max:50',
            'whatsapp'                    => 'nullable|string|max:50',
            'siret'                       => 'nullable|string|max:20',
            'ice'                         => 'nullable|string|max:32',
            'ca_annuel_tva_regime'        => 'nullable|boolean',
            'rc'                          => 'nullable|string|max:80',
            'patente'                     => 'nullable|string|max:64',
            'if_number'                   => 'nullable|string|max:32',
            'legal_form'                  => 'nullable|string|max:64',
            'cnss_employer'               => 'nullable|string|max:32',
            'capital_social'              => 'nullable|numeric|min:0',
            'meta'                        => 'nullable|array',
            // Référents S2G
            'commercial_id'               => 'nullable|exists:users,id',
            'responsable_technique_id'    => 'nullable|exists:users,id',
            'responsable_facturation_id'  => 'nullable|exists:users,id',
            'responsable_recouvrement_id' => 'nullable|exists:users,id',
            // GPS
            'lat'                         => 'nullable|numeric|between:-90,90',
            'lng'                         => 'nullable|numeric|between:-180,180',
            // Centre labo
            'lab_centre_group_id'         => 'nullable|integer|exists:lab_centre_groups,id',
        ];
    }
}
