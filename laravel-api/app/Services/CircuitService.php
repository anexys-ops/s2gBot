<?php

namespace App\Services;

use App\Models\BetonPvCommentaire;
use App\Models\ModuleSetting;
use App\Models\RapportBC;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Circuits de validation paramétrables (rapports béton, rapports de mission) : statuts libres, droits de
 * modification et d'impression par statut, groupes autorisés à consulter et à traiter, transitions par groupe.
 */
class CircuitService
{
    public const MODULES = ['beton' => 'Rapports béton', 'compactage' => 'Rapports de compactage', 'rapport_bc' => 'Rapports de mission'];

    /** @var array<string, array<int, array<string, mixed>>> */
    private array $cache = [];

    /** @var array<int, array<int, int>> */
    private array $groupes = [];

    private ?int $requete = null;

    /** Les valeurs mémorisées ne valent que pour la requête en cours (le service peut vivre plus longtemps qu'elle). */
    private function parRequete(): void
    {
        $id = spl_object_id(request());
        if ($this->requete !== $id) {
            $this->requete = $id;
            $this->cache = [];
            $this->groupes = [];
        }
    }

    /**
     * Statuts du circuit, dans l'ordre.
     *
     * @return array<int, array<string, mixed>>
     */
    public function statuts(string $module): array
    {
        $this->parRequete();
        if (! isset($this->cache[$module])) {
            $saved = ModuleSetting::query()->where('module_key', 'circuit_'.$module)->value('settings')['statuts'] ?? null;
            $this->cache[$module] = array_map(fn ($s) => $this->normaliser($s), is_array($saved) && $saved !== [] ? $saved : $this->defauts($module));
        }

        return $this->cache[$module];
    }

    /** Le circuit a-t-il été paramétré (sinon : comportement d'origine du module) ? */
    public function parametre(string $module): bool
    {
        return ModuleSetting::query()->where('module_key', 'circuit_'.$module)->exists();
    }

    /** @return array<string, mixed>|null */
    public function statut(string $module, ?string $code): ?array
    {
        foreach ($this->statuts($module) as $s) {
            if ($s['code'] === (string) $code) {
                return $s;
            }
        }

        return null;
    }

    /** Statut d'un document ; un code inconnu (statut supprimé) est traité comme le premier statut du circuit. */
    public function statutOuPremier(string $module, ?string $code): array
    {
        return $this->statut($module, $code) ?? $this->statuts($module)[0];
    }

    public function libelle(string $module, ?string $code): string
    {
        return $this->statut($module, $code)['libelle'] ?? (string) $code;
    }

    /** @return array<int, string> codes des statuts finaux (clôture du circuit). */
    public function codesFinaux(string $module): array
    {
        return array_values(array_map(fn ($s) => $s['code'], array_filter($this->statuts($module), fn ($s) => $s['final'])));
    }

    /** @return array<int, string> codes des statuts (non finaux) que l'utilisateur traite. */
    public function codesTraites(string $module, ?User $user): array
    {
        return array_values(array_map(fn ($s) => $s['code'], array_filter($this->statuts($module),
            fn ($s) => ! $s['final'] && $this->peutTraiter($module, $s['code'], $user))));
    }

    /** @return array<int, string> codes des statuts où la modification n'est pas autorisée. */
    public function codesVerrouilles(string $module): array
    {
        return array_values(array_map(fn ($s) => $s['code'], array_filter($this->statuts($module), fn ($s) => ! $s['modification'])));
    }

    /**
     * Traiter un statut : en modifier les données (si le statut l'autorise) et le faire passer à un autre statut.
     * Sans groupe ni personne désignés : les responsables et l'administration pour le béton, tous les utilisateurs habilités pour les rapports de mission.
     */
    public function peutTraiter(string $module, ?string $code, ?User $user): bool
    {
        $s = $this->statut($module, $code);
        if (! $user || ! $s) {
            return false;
        }
        // Dès qu'un groupe ou une personne est désigné, eux seuls traitent le statut — y compris face à un administrateur,
        // sinon chaque administrateur verrait tous les rapports « à traiter ». L'administrateur garde la main sur le paramétrage.
        if ($s['groupes_traitement'] !== [] || $s['utilisateurs_traitement'] !== []) {
            return in_array($user->id, $s['utilisateurs_traitement'], true)
                || array_intersect($s['groupes_traitement'], $this->groupesDe($user)) !== [];
        }
        if ($user->isLabAdmin()) {
            return true;
        }

        return $module === 'rapport_bc' ? true : $user->isResponsable();
    }

    public function peutConsulter(string $module, ?string $code, ?User $user): bool
    {
        $s = $this->statut($module, $code);
        if (! $user) {
            return false;
        }
        if (! $s || $user->isLabAdmin()) {
            return true;
        }
        $autorises = array_merge($s['groupes_consultation'], $s['groupes_traitement']);

        return $s['groupes_consultation'] === [] || in_array($user->id, $s['utilisateurs_traitement'], true)
            || array_intersect($autorises, $this->groupesDe($user)) !== [];
    }

    /** @return array<int, string> codes que l'utilisateur ne peut pas consulter. */
    public function codesMasques(string $module, ?User $user): array
    {
        return array_values(array_map(fn ($s) => $s['code'], array_filter($this->statuts($module), fn ($s) => ! $this->peutConsulter($module, $s['code'], $user))));
    }

    public function peutModifier(string $module, ?string $code, ?User $user): bool
    {
        $s = $this->statut($module, $code);

        return $s === null ? true : $s['modification'] && $this->peutTraiter($module, $code, $user);
    }

    public function peutImprimer(string $module, ?string $code, ?User $user): bool
    {
        $s = $this->statut($module, $code);

        return $s === null ? true : $s['impression'] && $this->peutConsulter($module, $code, $user);
    }

    /**
     * Statuts vers lesquels l'utilisateur peut faire passer un document.
     *
     * @return array<int, array{code: string, libelle: string}>
     */
    public function transitions(string $module, ?string $code, ?User $user): array
    {
        $s = $this->statut($module, $code);
        if (! $user || ! $s) {
            return [];
        }
        // Rapports de mission sans transition paramétrée : tout changement de statut reste possible, comme avant.
        $transitions = $s['transitions'] === [] && $module === 'rapport_bc'
            ? array_map(fn ($x) => ['vers' => $x['code'], 'groupes' => []], array_filter($this->statuts($module), fn ($x) => $x['code'] !== $s['code']))
            : $s['transitions'];
        $groupes = $this->groupesDe($user);
        $out = [];
        foreach ($transitions as $t) {
            $cible = $this->statut($module, $t['vers']);
            if (! $cible) {
                continue;
            }
            // Qui traite le statut peut toujours en faire les transitions ; les groupes de la transition s'y ajoutent.
            $ok = $this->peutTraiter($module, $code, $user) || array_intersect($t['groupes'], $groupes) !== [];
            if ($ok) {
                $out[] = ['code' => $cible['code'], 'libelle' => $cible['libelle']];
            }
        }

        return $out;
    }

    public function transitionAutorisee(string $module, ?string $de, string $vers, ?User $user): bool
    {
        return in_array($vers, array_column($this->transitions($module, $de, $user), 'code'), true);
    }

    /**
     * Enregistre le circuit d'un module.
     *
     * @param  array<int, array<string, mixed>>  $statuts
     * @return array<int, array<string, mixed>>
     */
    public function enregistrer(string $module, array $statuts): array
    {
        $statuts = array_values(array_map(fn ($s) => $this->normaliser($s), $statuts));
        $codes = array_column($statuts, 'code');
        if ($statuts === [] || in_array('', $codes, true)) {
            throw new InvalidArgumentException('Chaque statut doit avoir un code.');
        }
        if (count($codes) !== count(array_unique($codes))) {
            throw new InvalidArgumentException('Deux statuts portent le même code.');
        }
        foreach ($statuts as $s) {
            foreach ($s['transitions'] as $t) {
                if (! in_array($t['vers'], $codes, true) || $t['vers'] === $s['code']) {
                    throw new InvalidArgumentException("La transition du statut {$s['code']} vers « {$t['vers']} » n'est pas valide.");
                }
            }
        }
        $utilises = match ($module) {
            'beton' => BetonPvCommentaire::query()->distinct()->pluck('statut')->all(),
            'compactage' => DB::table('compactage_pvs')->whereNull('deleted_at')->distinct()->pluck('statut')->all(),
            default => RapportBC::query()->distinct()->pluck('statut')->all(),
        };
        $orphelins = array_diff(array_map('strval', $utilises), $codes);
        if ($orphelins !== []) {
            throw new InvalidArgumentException('Des rapports sont encore au statut « '.implode(' », « ', $orphelins).' » : ce statut ne peut pas être supprimé.');
        }

        DB::transaction(function () use ($module, $statuts, $codes) {
            ModuleSetting::query()->updateOrCreate(['module_key' => 'circuit_'.$module], ['settings' => ['statuts' => $statuts]]);
            if ($module === 'rapport_bc') {
                // La liste des statuts des rapports de mission reste la référence des écrans existants.
                $row = ModuleSetting::query()->firstOrNew(['module_key' => 'rapport_bc']);
                $row->settings = array_merge($row->settings ?? [], ['statuts' => $codes]);
                $row->save();
            }
        });
        unset($this->cache[$module]);

        return $this->statuts($module);
    }

    /** @return array<int, array<string, mixed>> */
    public function defauts(string $module): array
    {
        if ($module !== 'rapport_bc') {
            return [
                ['code' => '01', 'libelle' => 'Validation responsable laboratoire', 'modification' => true, 'modification_pv' => false, 'impression' => false, 'transitions' => [['vers' => '10']]],
                ['code' => '10', 'libelle' => 'Validation responsable contrôle', 'modification' => true, 'modification_pv' => true, 'impression' => false, 'transitions' => [['vers' => '20'], ['vers' => '01']]],
                ['code' => '20', 'libelle' => 'Validation directeur technique', 'modification' => true, 'modification_pv' => true, 'impression' => false, 'transitions' => [['vers' => '30'], ['vers' => '10']]],
                ['code' => '30', 'libelle' => 'À imprimer', 'modification' => false, 'modification_pv' => false, 'impression' => true, 'final' => true, 'transitions' => [['vers' => '20']]],
            ];
        }
        $libelles = ['brouillon' => 'Brouillon', 'referencement' => 'Référencement', 'preliminaire' => 'Préliminaire', 'valide' => 'Validé', 'archive' => 'Archivé'];

        return array_map(fn ($code) => ['code' => (string) $code, 'libelle' => $libelles[$code] ?? ucfirst((string) $code), 'modification' => true, 'modification_pv' => true, 'impression' => true, 'transitions' => []],
            array_values(array_unique(array_merge(RapportBC::getStatuts(), [RapportBC::STATUT_REFERENCEMENT]))));
    }

    /** @return array<string, mixed> */
    private function normaliser(mixed $s): array
    {
        $s = is_array($s) ? $s : ['code' => (string) $s];
        $ids = fn ($v) => array_values(array_unique(array_map('intval', array_filter((array) $v))));
        $code = trim((string) ($s['code'] ?? ''));

        return [
            'code' => $code,
            'libelle' => trim((string) ($s['libelle'] ?? '')) ?: $code,
            'modification' => (bool) ($s['modification'] ?? true),
            'modification_pv' => (bool) ($s['modification_pv'] ?? ($s['modification'] ?? true)) && (bool) ($s['modification'] ?? true),
            'impression' => (bool) ($s['impression'] ?? false),
            // Statut final : clôture du circuit. Par défaut, un statut verrouillé d'où l'on ne repart pas.
            'final' => array_key_exists('final', $s) ? (bool) $s['final']
                : ! ($s['modification'] ?? true) && array_filter((array) ($s['transitions'] ?? [])) === [],
            'groupes_consultation' => $ids($s['groupes_consultation'] ?? []),
            'groupes_traitement' => $ids($s['groupes_traitement'] ?? []),
            // Personnes désignées nommément, en plus des groupes.
            'utilisateurs_traitement' => $ids($s['utilisateurs_traitement'] ?? []),
            'transitions' => array_values(array_filter(array_map(fn ($t) => [
                'vers' => trim((string) (is_array($t) ? ($t['vers'] ?? '') : $t)),
                'groupes' => $ids(is_array($t) ? ($t['groupes'] ?? []) : []),
            ], (array) ($s['transitions'] ?? [])), fn ($t) => $t['vers'] !== '')),
        ];
    }

    /** @return array<int, int> */
    private function groupesDe(User $user): array
    {
        $this->parRequete();

        return $this->groupes[$user->id] ??= $user->accessGroups()->pluck('access_groups.id')->map(fn ($id) => (int) $id)->all();
    }
}
