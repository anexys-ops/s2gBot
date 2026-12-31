<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PasswordResetMail;
use App\Models\Agency;
use App\Models\Client;
use App\Models\Site;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Services\SecurityLogger;
use App\Services\SessionPresenceService;
use App\Services\TwoFactorService;
use App\Support\ClientPortalAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Password as PasswordBroker;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function __construct(
        private SecurityLogger $securityLogger,
        private ActivityLogger $activityLogger,
        private SessionPresenceService $presence,
        private TwoFactorService $twoFactor,
    ) {}

    public function forgotPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => 'required|email',
        ]);

        $message = 'Si cette adresse est reconnue, un e-mail de réinitialisation vient d\'être envoyé.';

        $throttleKey = 'password-reset:'.mb_strtolower(trim($validated['email']));
        if (RateLimiter::tooManyAttempts($throttleKey, 3)) {
            return response()->json(['message' => $message]);
        }
        RateLimiter::hit($throttleKey, 600);

        $user = User::query()->where('email', $validated['email'])->first();

        if ($user === null) {
            $this->securityLogger->log('password_reset_requested', $validated['email'], [
                'found' => false,
            ]);

            return response()->json(['message' => $message]);
        }

        $token = PasswordBroker::broker()->createToken($user);
        $frontendUrl = rtrim((string) env('FRONTEND_URL', config('app.url')), '/');
        $resetUrl = $frontendUrl.'/login/reinitialiser?token='.urlencode($token).'&email='.urlencode($user->email);

        try {
            Mail::to($user->email)->send(new PasswordResetMail($user, $resetUrl));
        } catch (\Throwable $e) {
            $this->securityLogger->log('password_reset_failed', $user->email, [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'message' => 'Envoi e-mail impossible pour le moment. Contactez l\'administrateur.',
            ], 503);
        }

        $this->securityLogger->log('password_reset_requested', $user->email, [
            'found' => true,
        ]);

        return response()->json(['message' => $message]);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => 'required|email',
            'token' => 'required|string',
            'password' => ['required', 'confirmed', Password::defaults()],
        ]);

        $status = PasswordBroker::broker()->reset(
            $validated,
            function (User $user, string $password): void {
                $user->forceFill(['password' => Hash::make($password)])->saveQuietly();
                $this->activityLogger->log($user, 'account.password.reset', $user);
            }
        );

        if ($status === PasswordBroker::PASSWORD_RESET) {
            return response()->json([
                'message' => 'Mot de passe mis à jour. Vous pouvez vous connecter.',
            ]);
        }

        return response()->json([
            'message' => __($status),
        ], 422);
    }

    public function login(Request $request): JsonResponse
    {
        $request->validate([
            'email' => 'required|email',
            'password' => 'required',
            'device_name' => 'nullable|string|max:255',
            'code' => 'nullable|string|max:20',
        ]);

        // Verrouillage par identifiant tente (pas par IP : l'infra devant cette
        // instance ne transmet pas l'IP reelle du client, tout le trafic mobile
        // remonte avec la meme adresse -- un throttle par IP bloquerait tout le
        // monde en meme temps qu'un bruteforce cible sur un seul compte).
        $email = mb_strtolower(trim((string) $request->input('email')));
        $throttleKey = 'login:'.$email;

        if (RateLimiter::tooManyAttempts($throttleKey, 5)) {
            $seconds = RateLimiter::availableIn($throttleKey);
            $this->securityLogger->log('login_throttled', $email, ['retry_after_seconds' => $seconds]);

            return response()->json([
                'message' => "Trop de tentatives échouées. Réessayez dans {$seconds} secondes.",
            ], 429);
        }

        // once() ne crée pas de session : une double authentification inachevée ne laisse aucun accès.
        if (! Auth::guard('web')->once($request->only('email', 'password'))) {
            RateLimiter::hit($throttleKey, 900);
            $this->securityLogger->log('login_failed', $email, [
                'reason' => 'invalid_credentials',
            ]);

            return response()->json(['message' => 'Identifiants invalides'], 401);
        }

        $user = Auth::guard('web')->user();
        // Double authentification : code demandé une fois activée ; mise en place imposée passé le délai de 7 jours.
        $code = trim((string) $request->input('code', ''));
        if ($this->twoFactor->active($user)) {
            if ($code === '') {
                return response()->json(['two_factor' => 'code', 'message' => 'Saisissez le code de votre application d’authentification.']);
            }
            if (! $this->twoFactor->verifier($user, $code)) {
                RateLimiter::hit($throttleKey, 900);
                $this->securityLogger->log('login_failed', $email, ['reason' => 'invalid_two_factor_code']);

                return response()->json(['two_factor' => 'code', 'message' => 'Code incorrect ou déjà utilisé.'], 422);
            }
        } elseif ($this->twoFactor->delaiDepasse($user)) {
            $codes = $code !== '' ? $this->twoFactor->confirmer($user, $code) : null;
            if ($codes === null) {
                if ($code !== '') {
                    RateLimiter::hit($throttleKey, 900);
                }

                return response()->json(['two_factor' => 'setup', 'setup' => $this->twoFactor->preparer($user),
                    'message' => $code !== '' ? 'Code incorrect : vérifiez l’heure de votre téléphone et réessayez.'
                        : 'Le délai de '.TwoFactorService::DELAI_JOURS.' jours est écoulé : activez la double authentification pour vous connecter.'], $code !== '' ? 422 : 200);
            }
            $recoveryCodes = $codes;
        }
        if ($user->first_login_at === null) {
            $user->forceFill(['first_login_at' => now()])->save();
        }
        RateLimiter::clear($throttleKey);
        $device = $request->input('device_name');
        $tokenName = is_string($device) && trim($device) !== '' ? trim($device) : 'spa';
        // Keep existing SPA tokens so another tab/device login does not disconnect active sessions.
        $accessToken = $user->createToken($tokenName);
        $token = $accessToken->plainTextToken;

        $this->activityLogger->log($user, 'auth.login', null, [
            'device' => $tokenName,
        ]);
        $this->presence->touch($user, $accessToken->accessToken, $request, '/login');

        $user->load(['client', 'site', 'agency', 'accessGroups', 'agencies']);
        $payload = $this->serializeUser($user);

        return response()->json([
            'user' => $payload,
            'token' => $token,
            'token_type' => 'Bearer',
        ] + (isset($recoveryCodes) ? ['recovery_codes' => $recoveryCodes] : []));
    }

    /** POST /two-factor/setup — prépare la mise en place pour l'utilisateur connecté. */
    public function twoFactorSetup(Request $request): JsonResponse
    {
        try {
            return response()->json($this->twoFactor->preparer($request->user()));
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    /** POST /two-factor/confirm — active la double authentification avec un premier code ; renvoie les codes de secours. */
    public function twoFactorConfirm(Request $request): JsonResponse
    {
        $data = $request->validate(['code' => 'required|string|max:12']);
        $codes = $this->twoFactor->confirmer($request->user(), $data['code']);
        if ($codes === null) {
            return response()->json(['message' => 'Code incorrect : vérifiez l’heure de votre téléphone et réessayez.'], 422);
        }
        $this->activityLogger->log($request->user(), 'auth.two_factor_enabled');

        return response()->json(['recovery_codes' => $codes, 'two_factor' => $this->twoFactor->etat($request->user())]);
    }

    /** DELETE /users/{user}/two-factor — remise à zéro par un administrateur (téléphone perdu ou changé). */
    public function twoFactorReset(Request $request, User $user): JsonResponse
    {
        if (! $request->user()->isLabAdmin()) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $this->twoFactor->reinitialiser($user);
        $this->activityLogger->log($request->user(), 'auth.two_factor_reset', $user);

        return response()->json(['two_factor' => $this->twoFactor->etat($user)]);
    }

    public function register(Request $request): JsonResponse
    {
        $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|max:255|unique:users',
            'password' => ['required', 'confirmed', Password::defaults()],
            'role' => 'required|in:client,site_contact',
            'client_id' => 'required_if:role,client,site_contact|nullable|exists:clients,id',
            'site_id' => 'required_if:role,site_contact|nullable|exists:sites,id',
        ]);

        $user = User::create([
            'name' => $request->name,
            'email' => $request->email,
            'password' => Hash::make($request->password),
            'role' => $request->role,
            'client_id' => $request->client_id,
            'site_id' => $request->site_id,
        ]);

        if ($user->site_id) {
            $site = Site::query()->find($user->site_id);
            if ($site && $site->agency_id) {
                $user->agencies()->sync([$site->agency_id]);
            }
        }

        $token = $user->createToken('spa')->plainTextToken;

        $user->load(['client', 'site', 'agency', 'accessGroups', 'agencies']);

        return response()->json([
            'user' => $this->serializeUser($user),
            'token' => $token,
            'token_type' => 'Bearer',
        ], 201);
    }

    /**
     * Liste minimale des clients pour le formulaire d'inscription (sans authentification).
     */
    public function registerClientList(): JsonResponse
    {
        $clients = Client::query()->orderBy('name')->get(['id', 'name']);

        return response()->json($clients);
    }

    /**
     * Chantiers d'un client pour l'inscription « contact chantier » (sans authentification).
     */
    public function registerSiteList(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'client_id' => 'required|integer|exists:clients,id',
        ]);

        $sites = Site::query()
            ->where('client_id', $validated['client_id'])
            ->orderBy('name')
            ->get(['id', 'name', 'client_id']);

        return response()->json($sites);
    }

    /**
     * Agences d'un client (inscription / choix tenant).
     */
    public function registerAgencyList(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'client_id' => 'required|integer|exists:clients,id',
        ]);

        $agencies = Agency::query()
            ->where('client_id', $validated['client_id'])
            ->orderByDesc('is_headquarters')
            ->orderBy('name')
            ->get(['id', 'name', 'client_id', 'is_headquarters', 'code']);

        return response()->json($agencies);
    }

    public function logout(Request $request): JsonResponse
    {
        $token = $request->user()->currentAccessToken();
        if ($token !== null) {
            $this->presence->removeToken($token->id);
            $this->activityLogger->log($request->user(), 'auth.logout');
            $token->delete();
        }

        return response()->json(['message' => 'Déconnexion réussie']);
    }

    public function user(Request $request): JsonResponse
    {
        $u = $request->user()->load(['client', 'site', 'accessGroups', 'agencies']);

        return response()->json($this->serializeUser($u));
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeUser(User $user): array
    {
        $data = $user->toArray();
        $data['effective_permissions'] = $user->effectivePermissionKeys();
        $data['two_factor'] = $this->twoFactor->etat($user);

        return array_merge($data, ClientPortalAccess::authPayload($user));
    }
}
