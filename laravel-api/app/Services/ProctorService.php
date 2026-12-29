<?php

namespace App\Services;

use App\Models\LabCentreGroup;
use App\Models\ProctorEchantillon;
use App\Models\ProctorPv;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/** Module « Essai Proctor » : PV traités un par un, saisie des pesées, courbe, optimum et rapport. */
class ProctorService
{
    /** Incertitudes annoncées dans le commentaire du rapport. */
    private const INCERTITUDE_PD = '0,0412';

    private const INCERTITUDE_PD_CORRIGEE = '0,0331';

    private const INCERTITUDE_W = '0,342';

    public function __construct(
        private readonly ProctorCalculService $calcul,
        private readonly LabReferenceService $references,
        private readonly BetonRapportService $signataires,
    ) {}

    public function mayAccess(?User $user): bool
    {
        return $user !== null && ($user->isInternal() || $user->isResponsable());
    }

    /** @return array<string, mixed> */
    public function options(): array
    {
        $choix = fn (array $l) => collect($l)->map(fn ($label, $value) => ['value' => (string) $value, 'label' => $label])->values();

        return [
            'normes' => $choix(ProctorPv::NORMES),
            'types' => $choix(ProctorPv::TYPES),
            'preleve_par' => $choix(ProctorPv::PRELEVE_PAR),
            'refus' => ProctorPv::REFUS,
            'mesures' => ProctorCalculService::MESURES,
            'lettres' => ['A', 'B', 'C'],
            'types_ps' => $choix(['estime' => 'Estimé', 'mesure' => 'Mesuré']),
            'techniciens' => User::query()->whereIn('role', User::ROLES_INTERNAL)->orderBy('name')->get(['id', 'name'])
                ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
            'centres' => LabCentreGroup::query()->where('active', true)->orderBy('sort_order')->get(['id', 'code', 'name']),
        ];
    }

    /** @param  array<string, mixed>  $filters */
    public function list(array $filters): Collection
    {
        $q = ProctorPv::query()->with(['client:id,name', 'site:id,name', 'technicien:id,name', 'centre:id,code'])->withCount('echantillons');
        foreach (['client_id', 'site_id', 'dossier_id', 'lab_centre_group_id'] as $k) {
            if (! empty($filters[$k])) {
                $q->where($k, (int) $filters[$k]);
            }
        }
        foreach (['norme', 'type_proctor'] as $k) {
            if (! empty($filters[$k])) {
                $q->where($k, $filters[$k]);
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
            $q->where(fn ($w) => $w->where('reference_labo', 'like', $term)->orWhere('reference_rapport', 'like', $term)->orWhere('lieu_prelevement', 'like', $term));
        }

        return $q->orderByDesc('date_prelevement')->orderByDesc('id')->limit(500)->get()->map(fn (ProctorPv $pv) => $this->summary($pv));
    }

    /** @return array<string, mixed> */
    public function detail(ProctorPv $pv): array
    {
        $pv->loadMissing(['client', 'site:id,name', 'technicien:id,name', 'centre:id,code,name', 'echantillons']);
        $ps = (float) ($pv->ps ?: 2.65);
        $lignes = $pv->echantillons->map(function (ProctorEchantillon $e) use ($pv, $ps) {
            $c = $this->calcul->calculer($pv->norme, $e->mesures ?? []);

            return [
                'id' => $e->id, 'ordre' => $e->ordre, 'numero' => $e->numero, 'mesures' => (object) ($e->mesures ?? []),
                'calcul' => $c,
                'sr100' => $c['teneur_eau'] !== null ? $this->calcul->saturation($c['teneur_eau'], 100, $ps) : null,
                'sr80' => $c['teneur_eau'] !== null ? $this->calcul->saturation($c['teneur_eau'], 80, $ps) : null,
            ];
        })->values();

        return $this->summary($pv) + [
            'code_client' => $pv->client?->prolab_code,
            'date_reception' => $pv->date_reception?->toDateString(),
            'date_emission' => $pv->date_emission?->toDateString(),
            'profondeur' => $pv->profondeur, 'couleur' => $pv->couleur, 'etat_reception' => $pv->etat_reception,
            'preleve_par' => $pv->preleve_par, 'preleve_par_autre' => $pv->preleve_par_autre,
            'designation_materiau' => $pv->designation_materiau, 'provenance' => $pv->provenance, 'destination' => $pv->destination,
            'refus' => (object) ($pv->refus ?? []),
            'ps' => $ps, 'dmax' => $pv->dmax, 'type_ps' => $pv->type_ps, 'dame' => $pv->dame, 'moule' => $pv->moule,
            'courbe_type' => $pv->courbe_type,
            'masse_volumique_corrigee' => $pv->masse_volumique_corrigee, 'teneur_eau_corrigee' => $pv->teneur_eau_corrigee,
            'commentaire' => $pv->commentaire, 'commentaire_manuel' => $pv->commentaire_manuel,
            'notes' => $pv->notes,
            'echantillons' => $lignes,
            'signataires' => $this->signataires->signatairesPourCentre($pv->lab_centre_group_id),
        ];
    }

    /**
     * Crée ou met à jour un PV avec ses échantillons (P1, P2… dans l'ordre des lignes), puis recalcule l'optimum.
     *
     * @param  array<string, mixed>  $data
     */
    public function save(?ProctorPv $pv, array $data, User $user): ProctorPv
    {
        return DB::transaction(function () use ($pv, $data, $user) {
            $creating = $pv === null;
            $pv ??= new ProctorPv(['created_by' => $user->id]);
            $pv->fill(collect($data)->except(['echantillons', 'refus', 'commentaire'])->all());
            if (array_key_exists('refus', $data)) {
                $tamis = ProctorPv::REFUS[$pv->norme] ?? [];
                $pv->refus = collect($data['refus'] ?? [])->only($tamis)->map(fn ($v) => trim((string) $v))->filter(fn ($v) => $v !== '')->all() ?: null;
            }
            if ($pv->etat_reception === null && $creating) {
                $pv->etat_reception = 'R.A.S';
            }
            if ($creating && trim((string) $pv->provenance) === '') {
                $pv->provenance = 'N.C';
            }
            if (array_key_exists('commentaire', $data)) {
                $texte = trim((string) $data['commentaire']);
                // Un commentaire différent du texte automatique est une correction manuelle : il n'est plus recalculé.
                $pv->commentaire_manuel = $texte !== '' && $texte !== (string) $this->commentaireAuto($pv, $pv->masse_volumique_seche_max, $pv->teneur_eau_optimale);
                $pv->commentaire = $texte !== '' ? $texte : null;
            }
            if ($creating && ! $pv->reference_labo) {
                $pv->reference_labo = $this->references->next('PR', (int) Carbon::parse($pv->date_essai ?? $pv->date_prelevement ?? now())->format('Y'));
            }
            $pv->save();

            if (array_key_exists('echantillons', $data)) {
                $champs = ProctorCalculService::MESURES[$pv->norme] ?? [];
                $lignes = array_values($data['echantillons'] ?? []);
                $existants = $pv->echantillons()->get()->keyBy('ordre');
                foreach ($lignes as $i => $ligne) {
                    $ordre = $i + 1;
                    $mesures = collect($ligne['mesures'] ?? [])->only($champs)
                        ->map(fn ($v) => $v === null || $v === '' ? null : (float) str_replace(',', '.', (string) $v))->filter(fn ($v) => $v !== null)->all();
                    $c = $this->calcul->calculer($pv->norme, $mesures);
                    $attrs = ['numero' => 'P'.$ordre, 'mesures' => $mesures ?: null, 'masse_volumique_humide' => $c['masse_volumique_humide'],
                        'masse_volumique_seche' => $c['masse_volumique_seche'], 'teneur_eau' => $c['teneur_eau']];
                    $existants->has($ordre) ? $existants[$ordre]->update($attrs) : $pv->echantillons()->create($attrs + ['ordre' => $ordre]);
                }
                $pv->echantillons()->where('ordre', '>', count($lignes))->delete();
            }
            $this->recalculer($pv);

            return $pv->fresh(['echantillons']);
        });
    }

    /** Optimum (ρd max, w optimale) et commentaire automatique, à partir des échantillons complets. */
    public function recalculer(ProctorPv $pv): void
    {
        $points = $pv->echantillons()->whereNotNull('masse_volumique_seche')->whereNotNull('teneur_eau')->get()
            ->map(fn (ProctorEchantillon $e) => ['w' => (float) $e->teneur_eau, 'pd' => (float) $e->masse_volumique_seche])->all();
        $opt = $this->calcul->optimum($points);
        $pv->masse_volumique_seche_max = $opt ? round($opt['pd'], 2) : null;
        $pv->teneur_eau_optimale = $opt ? round($opt['w'], 1) : null;
        if (! $pv->commentaire_manuel) {
            $pv->commentaire = $this->commentaireAuto($pv, $pv->masse_volumique_seche_max, $pv->teneur_eau_optimale);
        }
        $pv->save();
    }

    public function commentaireAuto(ProctorPv $pv, ?float $pd, ?float $w): ?string
    {
        if ($pd === null || $w === null) {
            return null;
        }
        $sigle = $pv->type_proctor === 'normal' ? 'OPN' : 'OPM';
        $nombre = fn (float $v, int $d) => rtrim(rtrim(number_format($v, $d, '.', ''), '0'), '.');

        // Valeurs corrigées saisies : le commentaire les annonce à la suite des valeurs mesurées.
        if ($pv->masse_volumique_corrigee !== null && $pv->teneur_eau_corrigee !== null) {
            return "L'essai Proctor réalisé sur l'échantillon testé a révélé une masse volumique sèche ρd({$sigle}) de ({$nombre($pd, 2)}± ".self::INCERTITUDE_PD.') Mg/m³ '
                ."avec une masse volumique corrigée ρ'd({$sigle}) de ({$nombre((float) $pv->masse_volumique_corrigee, 2)}± ".self::INCERTITUDE_PD_CORRIGEE.') Mg/m³ '
                ."et une teneur en eau W({$sigle}) de ({$nombre($w, 1)}± ".self::INCERTITUDE_W.') (%) '
                ."avec une teneur en eau corrigée W'({$sigle}) de ({$nombre((float) $pv->teneur_eau_corrigee, 1)}± ".self::INCERTITUDE_W.') (%).';
        }

        return "L'essai Proctor réalisé sur l'échantillon testé a révélé une masse volumique sèche ρd({$sigle}) de ({$nombre($pd, 2)}± ".self::INCERTITUDE_PD.") Mg/m³ "
            ."avec une teneur en eau W({$sigle}) de ({$nombre($w, 1)}± ".self::INCERTITUDE_W.') (%).';
    }

    /**
     * Résultat d'un essai Proctor pour un autre module (essai de compactage) : l'optimum et son contexte.
     *
     * @return array<string, mixed>
     */
    public function resultat(ProctorPv $pv): array
    {
        return [
            'id' => $pv->id, 'reference_labo' => $pv->reference_labo, 'norme' => $pv->norme, 'type_proctor' => $pv->type_proctor,
            'sigle' => $pv->type_proctor === 'normal' ? 'OPN' : 'OPM',
            'client_id' => $pv->client_id, 'site_id' => $pv->site_id, 'dossier_id' => $pv->dossier_id,
            'date_essai' => $pv->date_essai?->toDateString(), 'lieu_prelevement' => $pv->lieu_prelevement,
            'nature_materiau' => $pv->nature_materiau, 'designation_materiau' => $pv->designation_materiau,
            'masse_volumique_seche_max' => $pv->masse_volumique_seche_max, 'teneur_eau_optimale' => $pv->teneur_eau_optimale,
            'masse_volumique_corrigee' => $pv->masse_volumique_corrigee, 'teneur_eau_corrigee' => $pv->teneur_eau_corrigee,
        ];
    }

    /** @return array<string, mixed> */
    private function summary(ProctorPv $pv): array
    {
        return [
            'id' => $pv->id,
            'reference_labo' => $pv->reference_labo,
            'reference_rapport' => $pv->reference_rapport,
            'norme' => $pv->norme, 'norme_label' => ProctorPv::NORMES[$pv->norme] ?? $pv->norme,
            'type_proctor' => $pv->type_proctor, 'type_proctor_label' => ProctorPv::TYPES[$pv->type_proctor] ?? $pv->type_proctor,
            'sigle' => $pv->type_proctor === 'normal' ? 'OPN' : 'OPM',
            'client' => $pv->client ? ['id' => $pv->client->id, 'name' => $pv->client->name] : null,
            'chantier' => $pv->site ? ['id' => $pv->site->id, 'name' => $pv->site->name] : null,
            'dossier_id' => $pv->dossier_id,
            'centre' => $pv->centre ? ['id' => $pv->centre->id, 'code' => $pv->centre->code] : null,
            'technicien' => $pv->technicien ? ['id' => $pv->technicien->id, 'name' => $pv->technicien->name] : null,
            'date_prelevement' => $pv->date_prelevement?->toDateString(),
            'lieu_prelevement' => $pv->lieu_prelevement,
            'date_essai' => $pv->date_essai?->toDateString(),
            'nature_materiau' => $pv->nature_materiau,
            'nombre_echantillons' => $pv->echantillons_count ?? $pv->echantillons()->count(),
            'masse_volumique_seche_max' => $pv->masse_volumique_seche_max,
            'teneur_eau_optimale' => $pv->teneur_eau_optimale,
        ];
    }
}
