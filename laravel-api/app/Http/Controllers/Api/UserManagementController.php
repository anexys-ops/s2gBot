<?php

namespace App\Http\Controllers\Api;

use App\Support\ListQuery;
use App\Http\Controllers\Controller;
use App\Models\Agency;
use App\Models\User;
use App\Support\PermissionCatalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class UserManagementController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorizeUsers($request);

        $q = User::query()->with(['client', 'site', 'agency', 'accessGroups', 'agencies', 'labCentreGroups' => fn ($q) => $q->withoutGlobalScope('centres')->select('lab_centre_groups.id', 'code', 'name')]);
        ListQuery::filter($q, $request);
        ListQuery::sort($q, $request, [
            'nom' => 'users.name',
            'created_at' => 'users.created_at',
            'client' => ListQuery::byClientName('users'),
        ], $request->filled('sort') ? ListQuery::DEFAULT_SORT : 'nom');

        if ($search = trim((string) $request->query('search', ''))) {
            $q->where(function ($qq) use ($search) {
                $qq->where('name', 'like', '%'.$search.'%')
                    ->orWhere('email', 'like', '%'.$search.'%');
            });
        }

        return response()->json($q->paginate(ListQuery::perPage($request, 20)));
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeUsers($request);

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|email|max:255|unique:users,email',
            'password' => ['required', Password::defaults()],
            'phone' => 'nullable|string|max:40',
            'poste' => 'nullable|string|max:128',
            'expense_taux_km' => 'nullable|numeric|min:0',
            'expense_plafond_repas' => 'nullable|numeric|min:0',
            'expense_forfait_repas' => 'nullable|numeric|min:0',
            'role' => ['required', Rule::in([
                User::ROLE_LAB_ADMIN,
                User::ROLE_LAB_TECHNICIAN,
                User::ROLE_COMMERCIAL,
                User::ROLE_INGENIEUR,
                User::ROLE_LABORANTIN,
                User::ROLE_RESPONSABLE,
                User::ROLE_RECEPTIONNAIRE,
                User::ROLE_CLIENT,
                User::ROLE_SITE_CONTACT,
            ])],
            'client_id' => 'nullable|exists:clients,id',
            'site_id' => 'nullable|exists:sites,id',
            'agency_id' => 'nullable|exists:agencies,id',
            'access_group_ids' => 'nullable|array',
            'access_group_ids.*' => 'integer|exists:access_groups,id',
            'agency_ids' => 'nullable|array',
            'agency_ids.*' => 'integer|exists:agencies,id',
            'lab_centre_group_ids' => 'nullable|array',
            'lab_centre_group_ids.*' => 'integer|exists:lab_centre_groups,id',
        ]);

        $user = User::create([
            'name' => $validated['name'],
            'email' => $validated['email'],
            'password' => Hash::make($validated['password']),
            'phone' => $validated['phone'] ?? null,
            'poste' => isset($validated['poste']) ? trim((string) $validated['poste']) ?: null : null,
            'role' => $validated['role'],
            'client_id' => $validated['client_id'] ?? null,
            'site_id' => $validated['site_id'] ?? null,
            'agency_id' => self::resolveLabAgencyId($validated),
        ]);

        if (! empty($validated['access_group_ids'])) {
            $user->accessGroups()->sync($validated['access_group_ids']);
        }

        if (array_key_exists('agency_ids', $validated)) {
            self::syncAgenciesForUser($user, $validated['agency_ids'] ?? []);
        }
        if (array_key_exists('lab_centre_group_ids', $validated)) {
            $user->labCentreGroups()->sync($validated['lab_centre_group_ids'] ?? []);
        }

        return response()->json($user->fresh()->load(['client', 'site', 'agency', 'accessGroups', 'agencies', 'labCentreGroups' => fn ($q) => $q->withoutGlobalScope('centres')->select('lab_centre_groups.id', 'code', 'name')]), 201);
    }

    public function show(Request $request, User $user): JsonResponse
    {
        $this->authorizeUsers($request);

        return response()->json($user->load(['client', 'site', 'agency', 'accessGroups', 'agencies', 'labCentreGroups' => fn ($q) => $q->withoutGlobalScope('centres')->select('lab_centre_groups.id', 'code', 'name')]));
    }

    public function update(Request $request, User $user): JsonResponse
    {
        $this->authorizeUsers($request);

        $validated = $request->validate([
            'name' => 'sometimes|string|max:255',
            'email' => ['sometimes', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            'password' => ['nullable', Password::defaults()],
            'phone' => 'nullable|string|max:40',
            'poste' => 'nullable|string|max:128',
            'expense_taux_km' => 'nullable|numeric|min:0',
            'expense_plafond_repas' => 'nullable|numeric|min:0',
            'expense_forfait_repas' => 'nullable|numeric|min:0',
            'role' => ['sometimes', Rule::in([
                User::ROLE_LAB_ADMIN,
                User::ROLE_LAB_TECHNICIAN,
                User::ROLE_COMMERCIAL,
                User::ROLE_INGENIEUR,
                User::ROLE_LABORANTIN,
                User::ROLE_RESPONSABLE,
                User::ROLE_RECEPTIONNAIRE,
                User::ROLE_CLIENT,
                User::ROLE_SITE_CONTACT,
            ])],
            'client_id' => 'nullable|exists:clients,id',
            'site_id' => 'nullable|exists:sites,id',
            'agency_id' => 'nullable|exists:agencies,id',
            'access_group_ids' => 'nullable|array',
            'access_group_ids.*' => 'integer|exists:access_groups,id',
            'agency_ids' => 'nullable|array',
            'agency_ids.*' => 'integer|exists:agencies,id',
            'lab_centre_group_ids' => 'nullable|array',
            'lab_centre_group_ids.*' => 'integer|exists:lab_centre_groups,id',
        ]);

        if (isset($validated['password']) && $validated['password'] !== null && $validated['password'] !== '') {
            $validated['password'] = Hash::make($validated['password']);
        } else {
            unset($validated['password']);
        }

        if (array_key_exists('access_group_ids', $validated)) {
            $user->accessGroups()->sync($validated['access_group_ids'] ?? []);
            unset($validated['access_group_ids']);
        }

        if (array_key_exists('agency_ids', $validated)) {
            self::syncAgenciesForUser($user, $validated['agency_ids'] ?? []);
            unset($validated['agency_ids']);
        }

        if (array_key_exists('lab_centre_group_ids', $validated)) {
            $user->labCentreGroups()->sync($validated['lab_centre_group_ids'] ?? []);
            unset($validated['lab_centre_group_ids']);
        }

        if (array_key_exists('agency_id', $validated)) {
            $validated['agency_id'] = self::resolveLabAgencyId($validated);
        }

        if (array_key_exists('poste', $validated)) {
            $validated['poste'] = trim((string) ($validated['poste'] ?? '')) ?: null;
        }

        $user->fill($validated);
        $user->save();

        return response()->json($user->fresh()->load(['client', 'site', 'agency', 'accessGroups', 'agencies', 'labCentreGroups' => fn ($q) => $q->withoutGlobalScope('centres')->select('lab_centre_groups.id', 'code', 'name')]));
    }

    public function destroy(Request $request, User $user): JsonResponse
    {
        $this->authorizeUsers($request);

        if ($user->id === $request->user()->id) {
            return response()->json(['message' => 'Vous ne pouvez pas supprimer votre propre compte.'], 422);
        }

        $user->delete();

        return response()->json(null, 204);
    }

    private function authorizeUsers(Request $request): void
    {
        $u = $request->user();
        abort_unless(
            $u->isLabAdmin() || $u->hasCapability(PermissionCatalog::USERS_MANAGE),
            403,
            'Non autorisé'
        );
    }

    /**
     * @param  array<int, int|string>  $agencyIds
     */
    private static function syncAgenciesForUser(User $user, array $agencyIds): void
    {
        if ($agencyIds === []) {
            $user->agencies()->sync([]);

            return;
        }
        $cid = $user->client_id;
        if (! $cid) {
            $user->agencies()->sync([]);

            return;
        }
        $allowed = Agency::query()
            ->where('client_id', $cid)
            ->whereIn('id', array_map('intval', $agencyIds))
            ->pluck('id')
            ->all();
        $user->agencies()->sync($allowed);
    }

    /**
     * @param  array<string, mixed>  $validated
     */
    private static function resolveLabAgencyId(array $validated): ?int
    {
        if (! array_key_exists('agency_id', $validated) || $validated['agency_id'] === null || $validated['agency_id'] === '') {
            return null;
        }

        $id = (int) $validated['agency_id'];

        return Agency::query()->whereNull('client_id')->where('id', $id)->exists() ? $id : null;
    }
}
