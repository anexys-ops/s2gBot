<?php

namespace App\Services;

use App\Models\CompactageCommentaire;
use App\Models\CompactageHistorique;
use App\Models\CompactagePoint;
use App\Models\CompactagePv;
use App\Models\LabCentreGroup;
use App\Models\ProctorPv;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Module « Essai de compactage » : PV, points contrôlés, indice de compactage par rapport au Proctor de référence,
 * commentaire, puis rapport suivant le même circuit de validation paramétrable que le contrôle de béton.
 */
class CompactageService
{
    public const MODULE = 'compactage';

    /** Mesures saisies pour chaque point (volumes en cm³, masses en g). */
    public const MESURES = ['volume_initial', 'volume_final', 'masse_tare', 'masse_humide_tare', 'masse_seche_tare', 'masse_20mm'];

    private const PS = 2.65;

    public function __construct(
        private readonly CircuitService $circuit,
        private readonly LabReferenceService $references,
        private readonly BetonRapportService $signataires,
    ) {}

    public function mayAccess(?User $user): bool
    {
        return $user !== null && ($user->isInternal() || $user->isResponsable());
    }

    /**
     * Calculs d'un point, formules du cahier des charges.
     *
     * @param  array<string, mixed>  $m
     * @return array<string, float|null>
     */
    public function calculer(array $m, ?float $mvProctor): array
    {
        $v = fn (string $k): float => (float) str_replace(',', '.', (string) ($m[$k] ?? 0));
        $o = array_fill_keys(['volume_trou', 'masse_humide', 'masse_seche', 'masse_eau', 'teneur_eau', 'masse_volumique_humide', 'masse_volumique_seche',
            'pourcentage_20mm', 'masse_volumique_proctor', 'masse_volumique_corrigee', 'indice_compactage'], null);
        if ($v('volume_final') != 0.0) {
            $o['volume_trou'] = round($v('volume_final') - $v('volume_initial'), 2);
        }
        if ($v('masse_humide_tare') != 0.0) {
            $o['masse_humide'] = $v('masse_humide_tare') - $v('masse_tare');
        }
        if ($v('masse_seche_tare') != 0.0) {
            $o['masse_seche'] = round($v('masse_seche_tare') - $v('masse_tare'), 2);
        }
        if ($o['masse_humide'] !== null && $o['masse_seche'] !== null) {
            $o['masse_eau'] = round($o['masse_humide'] - $o['masse_seche'], 2);
        }
        if ($o['masse_eau'] !== null && $o['masse_seche']) {
            $o['teneur_eau'] = ($o['masse_eau'] / $o['masse_seche']) * 100;
        }
        if ($o['masse_humide'] !== null && $o['volume_trou']) {
            $o['masse_volumique_humide'] = $o['masse_humide'] / $o['volume_trou'];
        }
        if ($o['masse_volumique_humide'] !== null && $o['teneur_eau'] !== null) {
            $o['masse_volumique_seche'] = $o['masse_volumique_humide'] / (1 + $o['teneur_eau'] / 100);
        }
        if ($o['masse_seche']) {
            $o['pourcentage_20mm'] = ($v('masse_20mm') / $o['masse_seche']) * 100;
        }
        if ($mvProctor) {
            $o['masse_volumique_proctor'] = $mvProctor;
            if ($o['pourcentage_20mm'] !== null) {
                $o['masse_volumique_corrigee'] = $mvProctor / (1 + ($o['pourcentage_20mm'] / 100) * (($mvProctor / self::PS) - 1));
            }
        }
        if ($o['masse_volumique_seche'] !== null && $o['masse_volumique_corrigee']) {
            $o['indice_compactage'] = ($o['masse_volumique_seche'] / $o['masse_volumique_corrigee']) * 100;
        }
        foreach ($o as $k => $val) {
            if ($val !== null) {
                $o[$k] = round($val, in_array($k, ['masse_volumique_humide', 'masse_volumique_seche', 'masse_volumique_proctor', 'masse_volumique_corrigee'], true) ? 3 : 2);
            }
        }

        return $o;
    }

    /** @return array<string, mixed> */
    public function options(?User $user): array
    {
        return [
            'mesures' => self::MESURES,
            'commentaires' => $this->commentaires(true),
            'techniciens' => User::query()->whereIn('role', User::ROLES_INTERNAL)->orderBy('name')->get(['id', 'name'])
                ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
            'centres' => LabCentreGroup::query()->where('active', true)->orderBy('sort_order')->get(['id', 'code', 'name']),
            'statuts' => collect($this->circuit->statuts(self::MODULE))->map(fn ($s) => ['value' => $s['code'], 'label' => $s['libelle']])->values(),
            'peut_configurer' => $user !== null && ($user->isLabAdmin() || $user->isResponsable()),
        ];
    }

    public function commentaires(bool $actifs = false): Collection
    {
        return CompactageCommentaire::query()->when($actifs, fn ($q) => $q->where('actif', true))->orderBy('id')->get()
            ->map(fn (CompactageCommentaire $c) => ['id' => $c->id, 'code' => $c->code, 'libelle' => $c->libelle, 'actif' => $c->actif]);
    }

    /** @param  array<string, mixed>  $filters */
    public function list(array $filters): Collection
    {
        return $this->requete($filters)->orderByDesc('date_prelevement')->orderByDesc('id')->limit(500)->get()
            ->map(fn (CompactagePv $pv) => $this->resume($pv, $filters['_user'] ?? null));
    }

    /**
     * Rapports de compactage (PV complets) par onglet : à traiter, en cours, clôturés.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function rapports(array $filters, ?User $user): array
    {
        $finaux = $this->circuit->codesFinaux(self::MODULE);
        $traites = $this->circuit->codesTraites(self::MODULE, $user);
        $onglet = $filters['onglet'] ?? 'a_traiter';
        $q = $this->requete($filters)->where('complet', true);
        match ($onglet) {
            'a_traiter' => $q->whereIn('statut', $traites),
            'en_cours' => $q->whereNotIn('statut', array_merge($traites, $finaux)),
            default => $q->whereIn('statut', $finaux),
        };
        if (! empty($filters['statut'])) {
            $q->where('statut', $filters['statut']);
        }
        $garde = fn (array $st): bool => match ($onglet) {
            'a_traiter' => in_array($st['code'], $traites, true),
            'en_cours' => ! in_array($st['code'], $traites, true) && ! in_array($st['code'], $finaux, true),
            default => in_array($st['code'], $finaux, true),
        };

        return [
            'data' => $q->orderByDesc('updated_at')->limit(500)->get()->map(fn (CompactagePv $pv) => $this->resume($pv, $user))->values(),
            'statuts' => array_values(array_map(fn (array $st) => ['value' => $st['code'], 'label' => $st['libelle']],
                array_filter($this->circuit->statuts(self::MODULE), $garde))),
        ];
    }

    /** @return array<string, mixed> */
    public function detail(CompactagePv $pv, ?User $user): array
    {
        $pv->loadMissing(['client', 'site:id,name', 'technicien:id,name', 'centre:id,code,name', 'points', 'commentaireType:id,code']);

        return $this->resume($pv, $user) + [
            'code_client' => $pv->client?->prolab_code,
            'date_emission' => $pv->date_emission?->toDateString(),
            'notes' => $pv->notes,
            'compactage_commentaire_id' => $pv->compactage_commentaire_id,
            'commentaire_code' => $pv->commentaireType?->code,
            'points_commentaire' => $pv->points_commentaire ?? [],
            'commentaire' => $pv->commentaire,
            'commentaire_manuel' => $pv->commentaire_manuel,
            'points' => $pv->points->map(fn (CompactagePoint $p) => [
                'id' => $p->id, 'ordre' => $p->ordre, 'numero' => $p->numero, 'point_implantation' => $p->point_implantation,
                'implantation' => $p->implantation, 'nature' => $p->nature, 'mesures' => (object) ($p->mesures ?? []),
                'calcul' => $this->calculer($p->mesures ?? [], $pv->proctor_masse_volumique),
            ])->values(),
            'droits' => $this->droits($pv, $user),
            'signataires' => $this->signataires->signatairesPourCentre($pv->lab_centre_group_id),
            'historique' => $pv->historiques()->with('user:id,name')->limit(40)->get()->map(fn (CompactageHistorique $h) => [
                'id' => $h->id, 'action' => $h->action, 'de' => $h->de, 'vers' => $h->vers, 'detail' => $h->detail,
                'par' => $h->user?->name, 'le' => $h->created_at?->toIso8601String(),
            ])->values(),
        ];
    }

    /**
     * Crée ou met à jour un PV, ses points (P1, P2… dans l'ordre des lignes) et son commentaire.
     *
     * @param  array<string, mixed>  $data
     */
    public function save(?CompactagePv $pv, array $data, User $user): CompactagePv
    {
        if ($pv && $pv->complet && ! $this->droits($pv, $user)['modifier']) {
            throw new InvalidArgumentException($this->refus($pv));
        }

        return DB::transaction(function () use ($pv, $data, $user) {
            $creating = $pv === null;
            $pv ??= new CompactagePv(['created_by' => $user->id]);
            $pv->fill(collect($data)->only(['numero_pv', 'date_prelevement', 'date_emission', 'situation', 'client_id', 'site_id', 'dossier_id',
                'entreprise', 'technicien_id', 'lab_centre_group_id', 'notes'])->all());

            // Proctor de référence : un essai du même client et du même chantier ; ses valeurs sont copiées dans le PV.
            if (array_key_exists('proctor_pv_id', $data) && (int) $data['proctor_pv_id'] !== (int) $pv->proctor_pv_id || $creating) {
                $proctor = ProctorPv::query()->find($data['proctor_pv_id'] ?? null);
                if (! $proctor) {
                    throw new InvalidArgumentException('Sélectionnez le Proctor de référence.');
                }
                if (($pv->client_id && (int) $proctor->client_id !== (int) $pv->client_id) || ($pv->site_id && (int) $proctor->site_id !== (int) $pv->site_id)) {
                    throw new InvalidArgumentException('Le Proctor de référence doit appartenir au même client et au même chantier.');
                }
                if ($proctor->masse_volumique_seche_max === null) {
                    throw new InvalidArgumentException("L'essai Proctor {$proctor->reference_labo} n'a pas encore de masse volumique sèche maximale.");
                }
                $pv->fill([
                    'proctor_pv_id' => $proctor->id, 'proctor_reference' => $proctor->reference_labo,
                    'proctor_sigle' => $proctor->type_proctor === 'normal' ? 'OPN' : 'OPM', 'proctor_norme' => $proctor->norme,
                    'proctor_masse_volumique' => $proctor->masse_volumique_seche_max, 'proctor_teneur_eau' => $proctor->teneur_eau_optimale,
                ]);
            }
            if ($creating && ! $pv->reference_labo) {
                $pv->reference_labo = $this->references->next('CC', (int) Carbon::parse($pv->date_prelevement)->format('Y'));
            }
            $pv->save();

            if (array_key_exists('points', $data)) {
                $lignes = array_values($data['points'] ?? []);
                $existants = $pv->points()->get()->keyBy('ordre');
                foreach ($lignes as $i => $ligne) {
                    $ordre = $i + 1;
                    $mesures = collect($ligne['mesures'] ?? [])->only(self::MESURES)
                        ->map(fn ($v) => $v === null || $v === '' ? null : (float) str_replace(',', '.', (string) $v))->filter(fn ($v) => $v !== null)->all();
                    $c = $this->calculer($mesures, $pv->proctor_masse_volumique);
                    $texte = fn (string $k) => ($t = trim((string) ($ligne[$k] ?? ''))) !== '' ? $t : null;
                    $attrs = ['numero' => 'P'.$ordre, 'point_implantation' => $texte('point_implantation'), 'implantation' => $texte('implantation'),
                        'nature' => $texte('nature'), 'mesures' => $mesures ?: null, 'teneur_eau' => $c['teneur_eau'],
                        'masse_volumique_humide' => $c['masse_volumique_humide'], 'masse_volumique_seche' => $c['masse_volumique_seche'],
                        'indice_compactage' => $c['indice_compactage']];
                    $existants->has($ordre) ? $existants[$ordre]->update($attrs) : $pv->points()->create($attrs + ['ordre' => $ordre]);
                }
                $pv->points()->where('ordre', '>', count($lignes))->delete();
            } else {
                // Proctor changé : les indices suivent sa masse volumique.
                foreach ($pv->points()->get() as $p) {
                    $c = $this->calculer($p->mesures ?? [], $pv->proctor_masse_volumique);
                    $p->update(['indice_compactage' => $c['indice_compactage']]);
                }
            }

            $this->appliquerCommentaire($pv, $data);
            $this->evaluer($pv, $user);

            return $pv->fresh(['points']);
        });
    }

    /**
     * Commentaire du rapport : le commentaire type choisi (CC1 par défaut), dans lequel s'insèrent les points cochés.
     * Un texte retouché à la main est conservé tel quel.
     *
     * @param  array<string, mixed>  $data
     */
    private function appliquerCommentaire(CompactagePv $pv, array $data): void
    {
        if (array_key_exists('compactage_commentaire_id', $data)) {
            $pv->compactage_commentaire_id = $data['compactage_commentaire_id'] ?: null;
        }
        if (array_key_exists('points_commentaire', $data)) {
            $numeros = $pv->points()->pluck('numero')->all();
            $pv->points_commentaire = array_values(array_intersect($numeros, array_map('strval', (array) ($data['points_commentaire'] ?? [])))) ?: null;
        }
        $pv->compactage_commentaire_id ??= CompactageCommentaire::query()->where('actif', true)->orderBy('id')->value('id');
        $auto = $this->commentaireAuto($pv);
        if (array_key_exists('commentaire', $data)) {
            $texte = trim((string) $data['commentaire']);
            $pv->commentaire_manuel = $texte !== '' && $texte !== (string) $auto;
            $pv->commentaire = $texte !== '' ? $texte : $auto;
        } elseif (! $pv->commentaire_manuel) {
            $pv->commentaire = $auto;
        }
        $pv->save();
    }

    /** « Les résultats des essais effectués sur P1, P2 les échantillons prélevés… » : les points cochés s'insèrent dans le texte. */
    public function commentaireAuto(CompactagePv $pv): ?string
    {
        $libelle = CompactageCommentaire::query()->whereKey($pv->compactage_commentaire_id)->value('libelle');
        if ($libelle === null) {
            return null;
        }
        $points = implode(', ', $pv->points_commentaire ?? []);
        if ($points === '') {
            return $libelle;
        }
        if (preg_match('/\bsur\b/u', $libelle)) {
            return preg_replace('/\bsur\b/u', 'sur '.$points, $libelle, 1);
        }
        if (preg_match('/zones de prélèvements/u', $libelle)) {
            return preg_replace('/zones de prélèvements/u', 'zones de prélèvements '.$points, $libelle, 1);
        }

        return rtrim($libelle, '. ').' ('.$points.').';
    }

    /** Dès que tous les points ont leur indice de compactage, le PV devient un rapport au premier statut du circuit. */
    private function evaluer(CompactagePv $pv, User $user): void
    {
        $points = $pv->points()->get();
        $complet = $points->isNotEmpty() && $points->every(fn (CompactagePoint $p) => $p->indice_compactage !== null);
        $pv->complet = $complet;
        if ($complet && $pv->statut === null) {
            $pv->statut = $this->circuit->statuts(self::MODULE)[0]['code'];
            $pv->date_emission ??= now()->toDateString();
            $pv->save();
            $this->journal($pv, $user, 'creation', 'Tous les points sont calculés : rapport créé.', null, $pv->statut);

            return;
        }
        $pv->save();
    }

    public function changerStatut(CompactagePv $pv, User $user, string $vers, ?string $note = null): CompactagePv
    {
        if (! $pv->complet || $pv->statut === null) {
            throw new InvalidArgumentException('Ce PV n’est pas encore un rapport : tous ses points doivent être calculés.');
        }
        $de = $this->circuit->statutOuPremier(self::MODULE, $pv->statut)['code'];
        if (! $this->circuit->transitionAutorisee(self::MODULE, $de, $vers, $user)) {
            throw new InvalidArgumentException("Vous ne pouvez pas faire passer ce rapport du statut {$de} au statut {$vers}.");
        }
        $ordre = array_column($this->circuit->statuts(self::MODULE), 'code');
        $avance = array_search($vers, $ordre, true) > array_search($de, $ordre, true);
        $pv->statut = $vers;
        $pv->cloture_at = in_array($vers, $this->circuit->codesFinaux(self::MODULE), true) ? now() : null;
        $pv->save();
        $this->journal($pv, $user, $avance ? 'validation' : 'renvoi', $note, $de, $vers);

        return $pv;
    }

    /** Premier statut vers l'avant ouvert à l'utilisateur. */
    public function statutSuivant(CompactagePv $pv, User $user): ?string
    {
        $ordre = array_column($this->circuit->statuts(self::MODULE), 'code');
        $position = array_search($this->circuit->statutOuPremier(self::MODULE, $pv->statut)['code'], $ordre, true);

        return collect($this->circuit->transitions(self::MODULE, $pv->statut, $user))->pluck('code')
            ->filter(fn (string $code) => array_search($code, $ordre, true) > $position)
            ->sortBy(fn (string $code) => array_search($code, $ordre, true))->first();
    }

    /**
     * Validation en lot : chaque rapport sélectionné passe à son statut suivant si l'utilisateur en a le droit.
     *
     * @param  array<int, int>  $ids
     * @return array{traites: array<int, array<string, mixed>>, refus: array<int, array<string, mixed>>}
     */
    public function passerAuSuivant(array $ids, User $user): array
    {
        $traites = [];
        $refus = [];
        foreach (CompactagePv::query()->whereIn('id', $ids)->get() as $pv) {
            $de = (string) $pv->statut;
            try {
                if (! $this->circuit->peutTraiter(self::MODULE, $de, $user)) {
                    throw new InvalidArgumentException("Vous ne traitez pas le statut {$de}.");
                }
                $vers = $this->statutSuivant($pv, $user);
                if ($vers === null) {
                    throw new InvalidArgumentException("Aucun statut suivant n'est paramétré après le statut {$de}.");
                }
                $this->changerStatut($pv, $user, $vers);
                $traites[] = ['id' => $pv->id, 'reference' => 'PV N° '.$pv->numero_pv, 'de' => $de, 'vers' => $vers];
            } catch (InvalidArgumentException $e) {
                $refus[] = ['id' => $pv->id, 'reference' => 'PV N° '.$pv->numero_pv, 'message' => $e->getMessage()];
            }
        }

        return ['traites' => $traites, 'refus' => $refus];
    }

    /** @return array<string, mixed> */
    public function droits(CompactagePv $pv, ?User $user): array
    {
        // Tant que le PV n'est pas un rapport, il se saisit librement.
        if (! $pv->complet || $pv->statut === null) {
            return ['modifier' => true, 'imprimer' => false, 'traiter' => false, 'transitions' => []];
        }
        $statut = $this->circuit->statutOuPremier(self::MODULE, $pv->statut);
        $traite = $this->circuit->peutTraiter(self::MODULE, $statut['code'], $user);

        return [
            'modifier' => $statut['modification'] && $traite,
            'imprimer' => $this->circuit->peutImprimer(self::MODULE, $statut['code'], $user),
            'traiter' => $traite,
            'transitions' => $this->circuit->transitions(self::MODULE, $statut['code'], $user),
        ];
    }

    private function refus(CompactagePv $pv): string
    {
        $statut = $this->circuit->statutOuPremier(self::MODULE, $pv->statut);

        return $statut['modification']
            ? "Votre groupe ne traite pas le statut {$statut['code']} — {$statut['libelle']}."
            : "Le statut {$statut['code']} — {$statut['libelle']} n'autorise pas la modification.";
    }

    public function delete(CompactagePv $pv, ?User $user): void
    {
        if ($pv->complet && ! $this->droits($pv, $user)['modifier'] && ! $user?->isLabAdmin()) {
            throw new InvalidArgumentException($this->refus($pv));
        }
        $pv->forceDelete();
    }

    private function journal(CompactagePv $pv, ?User $user, string $action, ?string $detail, ?string $de, ?string $vers): void
    {
        CompactageHistorique::query()->create(['compactage_pv_id' => $pv->id, 'user_id' => $user?->id, 'action' => $action, 'de' => $de,
            'vers' => $vers, 'detail' => $detail, 'created_at' => now()]);
    }

    /** @param  array<string, mixed>  $filters */
    private function requete(array $filters)
    {
        $q = CompactagePv::query()->with(['client:id,name', 'site:id,name', 'technicien:id,name', 'centre:id,code'])->withCount('points');
        foreach (['client_id', 'site_id', 'lab_centre_group_id', 'proctor_pv_id'] as $k) {
            if (! empty($filters[$k])) {
                $q->where($k, (int) $filters[$k]);
            }
        }
        if (! empty($filters['du'])) {
            $q->whereDate('date_prelevement', '>=', $filters['du']);
        }
        if (! empty($filters['au'])) {
            $q->whereDate('date_prelevement', '<=', $filters['au']);
        }
        if (! empty($filters['numero'])) {
            $term = '%'.trim((string) $filters['numero']).'%';
            $q->where(fn ($w) => $w->where('numero_pv', 'like', $term)->orWhere('reference_labo', 'like', $term)->orWhere('proctor_reference', 'like', $term));
        }

        return $q;
    }

    /** @return array<string, mixed> */
    private function resume(CompactagePv $pv, ?User $user): array
    {
        $statut = $pv->statut !== null ? $this->circuit->statutOuPremier(self::MODULE, $pv->statut) : null;

        return [
            'id' => $pv->id,
            'numero_pv' => $pv->numero_pv,
            'reference_labo' => $pv->reference_labo,
            'date_prelevement' => $pv->date_prelevement?->toDateString(),
            'situation' => $pv->situation,
            'client' => $pv->client ? ['id' => $pv->client->id, 'name' => $pv->client->name] : null,
            'chantier' => $pv->site ? ['id' => $pv->site->id, 'name' => $pv->site->name] : null,
            'entreprise' => $pv->entreprise,
            'technicien' => $pv->technicien ? ['id' => $pv->technicien->id, 'name' => $pv->technicien->name] : null,
            'centre' => $pv->centre ? ['id' => $pv->centre->id, 'code' => $pv->centre->code] : null,
            'proctor' => ['id' => $pv->proctor_pv_id, 'reference' => $pv->proctor_reference, 'sigle' => $pv->proctor_sigle, 'norme' => $pv->proctor_norme,
                'masse_volumique' => $pv->proctor_masse_volumique, 'teneur_eau' => $pv->proctor_teneur_eau],
            'nombre_points' => $pv->points_count ?? $pv->points()->count(),
            'complet' => (bool) $pv->complet,
            'statut' => $statut['code'] ?? null,
            'statut_label' => $statut['libelle'] ?? 'En saisie',
            'signe' => (bool) ($statut['impression'] ?? false),
            'cloture' => $statut !== null && in_array($statut['code'], $this->circuit->codesFinaux(self::MODULE), true),
        ];
    }
}
