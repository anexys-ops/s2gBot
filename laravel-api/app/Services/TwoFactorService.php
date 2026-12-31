<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;

/**
 * Double authentification par application d'authentification (TOTP, RFC 6238 : SHA-1, 6 chiffres, 30 s).
 * Chaque utilisateur dispose de 7 jours, comptés depuis sa première connexion réussie, pour l'activer ;
 * passé ce délai, la connexion impose la mise en place. Une fois activée, le code est demandé à chaque connexion.
 */
class TwoFactorService
{
    public const DELAI_JOURS = 7;

    private const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public function active(User $user): bool
    {
        return $user->two_factor_confirmed_at !== null && $user->two_factor_secret !== null;
    }

    public function echeance(User $user): ?Carbon
    {
        return $user->first_login_at ? $user->first_login_at->copy()->addDays(self::DELAI_JOURS) : null;
    }

    /** Délai de mise en place dépassé : la connexion n'est plus possible sans activer la double authentification. */
    public function delaiDepasse(User $user): bool
    {
        return ! $this->active($user) && ($e = $this->echeance($user)) !== null && now()->greaterThanOrEqualTo($e);
    }

    /** @return array{active: bool, echeance: ?string, jours_restants: ?int, delai_jours: int} */
    public function etat(User $user): array
    {
        $active = $this->active($user);
        $echeance = $active ? null : $this->echeance($user);

        return [
            'active' => $active,
            'echeance' => $echeance?->toIso8601String(),
            'jours_restants' => $echeance ? max(0, (int) ceil(now()->diffInSeconds($echeance, false) / 86400)) : null,
            'delai_jours' => self::DELAI_JOURS,
        ];
    }

    /**
     * Prépare (ou reprend) la mise en place : un secret non confirmé, à enregistrer dans l'application d'authentification.
     *
     * @return array{secret: string, otpauth_url: string}
     */
    public function preparer(User $user): array
    {
        if ($this->active($user)) {
            throw new \InvalidArgumentException('La double authentification est déjà activée.');
        }
        if (! $user->two_factor_secret) {
            $user->forceFill(['two_factor_secret' => $this->nouveauSecret(), 'two_factor_confirmed_at' => null, 'two_factor_last_step' => null])->save();
        }
        $secret = $user->two_factor_secret;
        $emetteur = 'S2G';

        return ['secret' => $secret, 'otpauth_url' => 'otpauth://totp/'.rawurlencode($emetteur.':'.$user->email).'?secret='.$secret.'&issuer='.rawurlencode($emetteur).'&algorithm=SHA1&digits=6&period=30'];
    }

    /**
     * Confirme la mise en place avec un premier code valide et remet les codes de secours (affichés une seule fois).
     *
     * @return array<int, string>|null null si le code est faux
     */
    public function confirmer(User $user, string $code): ?array
    {
        if ($this->active($user) || ! $user->two_factor_secret || ! $this->codeValide($user, $code)) {
            return null;
        }
        $codes = array_map(fn () => strtoupper(bin2hex(random_bytes(2)).'-'.bin2hex(random_bytes(2)).'-'.bin2hex(random_bytes(2))), range(1, 8));
        $user->forceFill(['two_factor_confirmed_at' => now(), 'two_factor_recovery_codes' => array_map(fn ($c) => Hash::make($c), $codes)])->save();

        return $codes;
    }

    /** Vérifie, à la connexion, le code de l'application ou un code de secours (utilisable une seule fois). */
    public function verifier(User $user, string $code): bool
    {
        if (! $this->active($user)) {
            return false;
        }
        if ($this->codeValide($user, $code)) {
            return true;
        }
        $saisi = strtoupper(trim($code));
        $restants = $user->two_factor_recovery_codes ?? [];
        foreach ($restants as $i => $hash) {
            if (strlen($saisi) === 14 && Hash::check($saisi, $hash)) {
                unset($restants[$i]);
                $user->forceFill(['two_factor_recovery_codes' => array_values($restants)])->save();

                return true;
            }
        }

        return false;
    }

    /** Remise à zéro par un administrateur : l'utilisateur retrouve un délai complet à sa prochaine connexion. */
    public function reinitialiser(User $user): void
    {
        $user->forceFill(['two_factor_secret' => null, 'two_factor_recovery_codes' => null, 'two_factor_confirmed_at' => null, 'two_factor_last_step' => null, 'first_login_at' => null])->save();
    }

    /** Code à 6 chiffres du secret pour un pas de temps donné. */
    public function code(string $secret, ?int $pas = null): string
    {
        $pas ??= intdiv(now()->getTimestamp(), 30);
        $hmac = hash_hmac('sha1', pack('J', $pas), $this->base32Decode($secret), true);
        $o = ord($hmac[19]) & 0x0F;
        $n = ((ord($hmac[$o]) & 0x7F) << 24) | (ord($hmac[$o + 1]) << 16) | (ord($hmac[$o + 2]) << 8) | ord($hmac[$o + 3]);

        return str_pad((string) ($n % 1000000), 6, '0', STR_PAD_LEFT);
    }

    /** Tolère un pas d'écart d'horloge ; un même code ne sert qu'une fois. */
    private function codeValide(User $user, string $code): bool
    {
        $code = preg_replace('/\s+/', '', $code);
        if (! preg_match('/^\d{6}$/', (string) $code)) {
            return false;
        }
        $actuel = intdiv(now()->getTimestamp(), 30);
        foreach ([$actuel, $actuel - 1, $actuel + 1] as $pas) {
            if ($pas > (int) $user->two_factor_last_step && hash_equals($this->code($user->two_factor_secret, $pas), $code)) {
                $user->forceFill(['two_factor_last_step' => $pas])->save();

                return true;
            }
        }

        return false;
    }

    private function nouveauSecret(): string
    {
        $out = '';
        foreach (str_split(implode('', array_map(fn ($b) => str_pad(decbin(ord($b)), 8, '0', STR_PAD_LEFT), str_split(random_bytes(20)))), 5) as $bloc) {
            $out .= self::ALPHABET[bindec($bloc)];
        }

        return $out;
    }

    private function base32Decode(string $secret): string
    {
        $bits = '';
        foreach (str_split(strtoupper($secret)) as $c) {
            $p = strpos(self::ALPHABET, $c);
            if ($p !== false) {
                $bits .= str_pad(decbin($p), 5, '0', STR_PAD_LEFT);
            }
        }
        $out = '';
        foreach (str_split($bits, 8) as $octet) {
            if (strlen($octet) === 8) {
                $out .= chr(bindec($octet));
            }
        }

        return $out;
    }
}
