<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TwoFactorService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Double authentification : délai de 7 jours depuis la première connexion, mise en place, code à chaque connexion, secours, remise à zéro. */
class TwoFactorTest extends TestCase
{
    use RefreshDatabase;

    public function test_code_conforme_a_la_rfc_6238(): void
    {
        // Vecteur de la RFC 6238 (SHA-1, secret « 12345678901234567890 », T = 59 s → 94287082, soit 287082 sur 6 chiffres).
        $this->assertSame('287082', app(TwoFactorService::class)->code('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', intdiv(59, 30)));
    }

    public function test_delai_de_sept_jours_puis_mise_en_place_imposee(): void
    {
        $svc = app(TwoFactorService::class);
        Carbon::setTestNow('2027-01-01 09:00:00');
        $user = User::factory()->create(['email' => 'a.bri@labo.ma', 'password' => 'password', 'role' => User::ROLE_LAB_TECHNICIAN]);
        $id = ['email' => 'a.bri@labo.ma', 'password' => 'password'];

        // Première connexion réussie : le délai de 7 jours démarre.
        $this->postJson('/api/login', $id)->assertOk()->assertJsonPath('user.two_factor.active', false)->assertJsonPath('user.two_factor.jours_restants', 7)
            ->assertJsonStructure(['token']);
        $this->assertSame('2027-01-01 09:00:00', $user->fresh()->first_login_at->toDateTimeString());
        // Une connexion ratée ne démarre ni ne décale rien ; les suivantes non plus.
        Carbon::setTestNow('2027-01-07 09:00:00');
        $this->postJson('/api/login', $id)->assertOk()->assertJsonPath('user.two_factor.jours_restants', 1)->assertJsonStructure(['token']);
        $this->assertSame('2027-01-01 09:00:00', $user->fresh()->first_login_at->toDateTimeString());

        // Délai écoulé : plus de jeton, la mise en place est imposée à la connexion.
        Carbon::setTestNow('2027-01-08 09:00:00');
        $r = $this->postJson('/api/login', $id)->assertOk()->assertJsonPath('two_factor', 'setup')->assertJsonMissingPath('token');
        $secret = $r->json('setup.secret');
        $this->assertMatchesRegularExpression('/^[A-Z2-7]{32}$/', $secret);
        $this->assertStringContainsString('otpauth://totp/S2G%3Aa.bri%40labo.ma?secret='.$secret, $r->json('setup.otpauth_url'));
        // Le secret reste le même tant qu'il n'est pas confirmé ; un mauvais code est refusé.
        $this->postJson('/api/login', $id + ['code' => '000000'])->assertStatus(422)->assertJsonPath('setup.secret', $secret)->assertJsonMissingPath('token');
        $ok = $this->postJson('/api/login', $id + ['code' => $svc->code($secret)])->assertOk()->assertJsonPath('user.two_factor.active', true)->assertJsonCount(8, 'recovery_codes');
        $secours = $ok->json('recovery_codes.0');
        $this->assertArrayNotHasKey('two_factor_secret', $ok->json('user'));

        // Désormais : code demandé à chaque connexion, jamais deux fois le même.
        $this->postJson('/api/login', $id)->assertOk()->assertJsonPath('two_factor', 'code')->assertJsonMissingPath('token');
        $this->postJson('/api/login', $id + ['code' => $svc->code($secret)])->assertStatus(422);
        Carbon::setTestNow('2027-01-08 09:01:00');
        $this->postJson('/api/login', $id + ['code' => $svc->code($secret)])->assertOk()->assertJsonStructure(['token']);
        // Code de secours : une seule fois.
        $this->postJson('/api/login', $id + ['code' => $secours])->assertOk()->assertJsonStructure(['token']);
        $this->postJson('/api/login', $id + ['code' => $secours])->assertStatus(422);

        // Remise à zéro par un administrateur : nouveau délai complet à la prochaine connexion.
        $this->actingAs($user, 'sanctum')->deleteJson("/api/users/{$user->id}/two-factor")->assertForbidden();
        $this->actingAs(User::factory()->create(['role' => User::ROLE_LAB_ADMIN]), 'sanctum')->deleteJson("/api/users/{$user->id}/two-factor")->assertOk();
        $this->postJson('/api/login', $id)->assertOk()->assertJsonPath('user.two_factor.jours_restants', 7)->assertJsonStructure(['token']);
    }

    public function test_mise_en_place_volontaire_pendant_le_delai(): void
    {
        $svc = app(TwoFactorService::class);
        $user = User::factory()->create(['password' => 'password', 'role' => User::ROLE_LAB_TECHNICIAN]);
        $this->actingAs($user, 'sanctum');
        $secret = $this->postJson('/api/two-factor/setup')->assertOk()->json('secret');
        $this->postJson('/api/two-factor/confirm', ['code' => '123456'])->assertStatus(422);
        $this->postJson('/api/two-factor/confirm', ['code' => $svc->code($secret)])->assertOk()->assertJsonCount(8, 'recovery_codes')->assertJsonPath('two_factor.active', true);
        $this->postJson('/api/two-factor/setup')->assertStatus(422);
        $this->getJson('/api/user')->assertOk()->assertJsonPath('two_factor.active', true)->assertJsonMissingPath('two_factor_secret');
    }
}
