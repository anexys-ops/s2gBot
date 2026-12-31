<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Droits d'accès par centre, appliqués de façon centralisée à tous les modules.
 *
 * Un utilisateur interne affecté à un ou plusieurs centres ne voit que ces centres dans les listes de choix,
 * et que les documents de ces centres dans les fenêtres de consultation, de recherche et de suivi.
 * Sans affectation, il garde la vision de tous les centres. Les documents sans centre restent visibles de tous.
 */
final class CentreAccess
{
    /** @var array<int, array<int, int>> */
    private static array $cache = [];

    private static ?int $requete = null;

    /** @return array<int, int>|null identifiants des centres autorisés, ou null si l'utilisateur n'est pas restreint. */
    public static function ids(?User $user = null): ?array
    {
        $user ??= self::utilisateur();
        if (! $user || ! $user->isInternal()) {
            return null;
        }
        // Mémorisé le temps de la requête en cours.
        $id = spl_object_id(request());
        if (self::$requete !== $id) {
            self::$requete = $id;
            self::$cache = [];
        }
        self::$cache[$user->id] ??= DB::table('lab_centre_group_user')->where('user_id', $user->id)->pluck('lab_centre_group_id')->map(fn ($v) => (int) $v)->all();

        return self::$cache[$user->id] === [] ? null : self::$cache[$user->id];
    }

    public static function autorise(?int $centreId, ?User $user = null): bool
    {
        $ids = self::ids($user);

        return $ids === null || $centreId === null || in_array($centreId, $ids, true);
    }

    /** Limite une requête aux documents des centres autorisés (ceux sans centre restent visibles). */
    public static function appliquer(Builder $query, string $colonne): void
    {
        $ids = self::ids();
        if ($ids !== null) {
            $query->where(fn (Builder $q) => $q->whereNull($colonne)->orWhereIn($colonne, $ids));
        }
    }

    public static function vider(): void
    {
        self::$cache = [];
        self::$requete = null;
    }

    private static function utilisateur(): ?User
    {
        if (app()->runningInConsole() && ! app()->runningUnitTests()) {
            return null;
        }
        $user = auth('sanctum')->user() ?? auth()->user();

        return $user instanceof User ? $user : null;
    }
}
