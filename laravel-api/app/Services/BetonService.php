<?php

namespace App\Services;

use App\Models\BetonCommentaire;
use App\Models\BetonEprouvette;
use App\Models\BetonPv;
use App\Models\LabCentreGroup;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/** Module « Contrôle de béton » (lot A) : PV, éprouvettes, réception et liste d'écrasement. */
class BetonService
{
    public const TYPE_LABELS = [
        BetonPv::TYPE_COMPRESSION => 'Compression',
        BetonPv::TYPE_FENDAGE => 'Traction par fendage',
        BetonPv::TYPE_FLEXION => 'Traction par flexion',
        BetonPv::TYPE_CONVENANCE => 'Convenance',
    ];

    public const CLASSES_BETON = ['B10', 'B15', 'B20', 'B25', 'B30', 'B35', 'B40', 'B45', 'B50'];

    public function __construct(
        private readonly BetonCalculService $calcul,
        private readonly LabReferenceService $references,
        private readonly BetonCommentaireService $commentaires,
    ) {}

    public function mayAccess(?User $user): bool
    {
        return $user !== null && ($user->isInternal() || $user->isResponsable());
    }

    /** Paramétrage (commentaires, lieux) : administration du laboratoire et responsables. */
    public function mayConfigure(?User $user): bool
    {
        return $user !== null && ($user->isLabAdmin() || $user->isResponsable());
    }

    /** @return array<string, mixed> */
    public function options(): array
    {
        return [
            'types' => collect(self::TYPE_LABELS)->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values(),
            'classes' => self::CLASSES_BETON,
            'rapport_infos_defaut' => BetonRapportService::INFOS,
            'lieux' => $this->commentaires->lieux(true)->pluck('libelle')->values(),
            'types_controle' => collect(BetonCommentaire::TYPES)->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values(),
            'techniciens' => User::query()->whereIn('role', User::ROLES_INTERNAL)->orderBy('name')->get(['id', 'name'])
                ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
            'centres' => LabCentreGroup::query()->where('active', true)->orderBy('sort_order')->get(['id', 'code', 'name']),
        ];
    }

    /** @param  array<string, mixed>  $filters */
    public function list(array $filters): Collection
    {
        $q = BetonPv::query()->with(['client:id,name', 'site:id,name', 'technicien:id,name', 'centre:id,code', 'eprouvettes']);
        if (! empty($filters['client_id'])) {
            $q->where('client_id', (int) $filters['client_id']);
        }
        if (! empty($filters['site_id'])) {
            $q->where('site_id', (int) $filters['site_id']);
        }
        if (! empty($filters['du'])) {
            $q->whereDate('date_prelevement', '>=', $filters['du']);
        }
        if (! empty($filters['au'])) {
            $q->whereDate('date_prelevement', '<=', $filters['au']);
        }
        if (! empty($filters['reception_du'])) {
            $q->whereDate('date_reception', '>=', $filters['reception_du']);
        }
        if (! empty($filters['reception_au'])) {
            $q->whereDate('date_reception', '<=', $filters['reception_au']);
        }
        if (! empty($filters['numero'])) {
            $term = '%'.trim((string) $filters['numero']).'%';
            $q->where(fn ($w) => $w->where('numero_pv', 'like', $term)->orWhere('reference_labo', 'like', $term));
        }

        return $q->orderByDesc('date_prelevement')->orderByDesc('id')->limit(500)->get()
            ->map(fn (BetonPv $pv) => $this->summary($pv));
    }

    /** @return array<string, mixed> */
    public function detail(BetonPv $pv): array
    {
        $pv->loadMissing(['client:id,name', 'site:id,name', 'technicien:id,name', 'centre:id,code', 'eprouvettes', 'commentaires.commentaire:id,code']);

        return $this->summary($pv) + [
            'eprouvettes' => $pv->eprouvettes->map(fn (BetonEprouvette $e) => $this->eprouvetteRow($e, $pv))->values(),
            'commentaires' => $pv->commentaires->map(fn ($c) => $this->commentaires->pvCommentaireRow($c))->values(),
        ];
    }

    /**
     * Crée ou met à jour un PV et régénère ses éprouvettes (numéro PV/ordre, date d'essai = prélèvement + âge).
     *
     * @param  array<string, mixed>  $data
     */
    public function save(?BetonPv $pv, array $data, User $user): BetonPv
    {
        $ages = array_values($data['eprouvettes'] ?? []);
        if ($ages === []) {
            throw new InvalidArgumentException('Indiquez au moins une éprouvette.');
        }

        return DB::transaction(function () use ($pv, $data, $ages, $user) {
            $creating = $pv === null;
            $pv ??= new BetonPv(['created_by' => $user->id]);
            $pv->fill(collect($data)->except(['eprouvettes', 'rapport_infos'])->all());
            if (array_key_exists('rapport_infos', $data)) {
                $pv->rapport_infos = collect($data['rapport_infos'] ?? [])->only(array_keys(BetonRapportService::INFOS))
                    ->map(fn ($v) => trim((string) $v))->all() ?: null;
            }
            if ($creating && ! $pv->reference_labo) {
                $pv->reference_labo = $this->references->next('BET', (int) Carbon::parse($pv->date_prelevement)->format('Y'));
            }
            if ($creating && ! $pv->date_reception) {
                $pv->date_reception = $pv->date_prelevement;
            }
            $pv->save();

            $existing = $pv->eprouvettes()->get()->keyBy('ordre');
            foreach ($ages as $i => $age) {
                $ordre = $i + 1;
                $valeur = max(0, (int) ($age['age_valeur'] ?? 0));
                $unite = strtoupper((string) ($age['age_unite'] ?? 'J')) === 'H' ? 'H' : 'J';
                $attrs = [
                    'numero' => $pv->numero_pv.'/'.$ordre,
                    'age_valeur' => $valeur,
                    'age_unite' => $unite,
                    'date_essai' => $this->dateEssai($pv->date_prelevement, $valeur, $unite),
                ];
                $row = $existing->get($ordre);
                if ($row) {
                    $row->update($attrs);
                } else {
                    $pv->eprouvettes()->create($attrs + [
                        'ordre' => $ordre,
                        'statut' => BetonEprouvette::STATUT_EN_ATTENTE,
                        'etat_surface' => 'Plane',
                        'type_rupture' => 'Correcte',
                    ]);
                }
            }
            $surplus = $existing->filter(fn (BetonEprouvette $e) => $e->ordre > count($ages));
            if ($surplus->contains(fn (BetonEprouvette $e) => $e->statut === BetonEprouvette::STATUT_VALIDE)) {
                throw new InvalidArgumentException('Impossible de retirer une éprouvette déjà écrasée et validée.');
            }
            $surplus->each->delete();
            if (! $creating) {
                $this->commentaires->synchroniser($pv);
            }

            return $pv->fresh(['eprouvettes']);
        });
    }

    public function updateReception(BetonPv $pv, ?string $date): BetonPv
    {
        $pv->update(['date_reception' => $date]);

        return $pv;
    }

    /**
     * Supprime un PV avec ses éprouvettes et ses rapports. Dès qu'une éprouvette est validée,
     * seule l'administration du laboratoire peut le faire. Le numéro de PV redevient disponible.
     */
    public function delete(BetonPv $pv, ?User $user = null): void
    {
        if ($pv->eprouvettes()->where('statut', BetonEprouvette::STATUT_VALIDE)->exists() && ! $user?->isLabAdmin()) {
            throw new InvalidArgumentException('Ce PV a des éprouvettes déjà écrasées et validées : seul un administrateur peut le supprimer.');
        }
        $pv->forceDelete();
    }

    /**
     * Liste d'écrasement : éprouvettes dont la date d'essai est arrivée et pas encore validées.
     *
     * @param  array<string, mixed>  $filters
     */
    public function ecrasement(array $filters): Collection
    {
        $type = (string) ($filters['type_essai'] ?? BetonPv::TYPE_COMPRESSION);
        $du = $filters['du'] ?? ($filters['date'] ?? now()->toDateString());
        $au = $filters['au'] ?? $du;
        $historique = ! empty($filters['historique']);

        $q = BetonEprouvette::query()
            ->with(['pv.client:id,name', 'pv.site:id,name', 'pv.technicien:id,name', 'pv.centre:id,code'])
            ->whereHas('pv', function ($w) use ($type, $filters) {
                $w->where('type_essai', $type);
                if (! empty($filters['lab_centre_group_id'])) {
                    $w->where('lab_centre_group_id', (int) $filters['lab_centre_group_id']);
                }
            })
            ->whereDate('date_essai', '<=', $au);
        if ($historique) {
            $q->where('statut', BetonEprouvette::STATUT_VALIDE)->whereDate('date_essai', '>=', $du);
        } else {
            $q->where('statut', '!=', BetonEprouvette::STATUT_VALIDE);
            if (empty($filters['retards'])) {
                $q->whereDate('date_essai', '>=', $du);
            }
        }

        return $q->orderBy('date_essai')->orderBy('numero')->limit(1000)->get()
            ->map(fn (BetonEprouvette $e) => $this->eprouvetteRow($e, $e->pv, true));
    }

    /**
     * Enregistre (et, si demandé, valide) les résultats de plusieurs éprouvettes en une seule opération.
     *
     * @param  array<int, array<string, mixed>>  $items
     * @return array{enregistrees: int, validees: int, commentaires: array<int, array<string, mixed>>}
     */
    public function saisirResultats(array $items, bool $valider, User $user): array
    {
        return DB::transaction(function () use ($items, $valider, $user) {
            $rows = BetonEprouvette::query()->with('pv')
                ->whereIn('id', collect($items)->pluck('id')->all())->lockForUpdate()->get()->keyBy('id');
            $validees = 0;
            $series = [];
            foreach ($items as $item) {
                /** @var BetonEprouvette|null $e */
                $e = $rows->get((int) ($item['id'] ?? 0));
                if (! $e) {
                    throw new InvalidArgumentException('Éprouvette introuvable.');
                }
                if ($e->statut === BetonEprouvette::STATUT_VALIDE) {
                    throw new InvalidArgumentException("L'éprouvette {$e->numero} est déjà validée.");
                }
                foreach (BetonEprouvette::MESURES as $k) {
                    if (array_key_exists($k, $item)) {
                        $e->{$k} = $item[$k] === null || $item[$k] === '' ? null : (float) $item[$k];
                    }
                }
                foreach (['etat_surface', 'type_rupture', 'etat_humidite'] as $k) {
                    if (array_key_exists($k, $item)) {
                        $e->{$k} = $item[$k] !== null && $item[$k] !== '' ? (string) $item[$k] : null;
                    }
                }
                $e->fill($this->calcul->calculer($e->pv->type_essai, $e->only(BetonEprouvette::MESURES)));
                $e->saisi_par = $user->id;
                if ($e->statut === BetonEprouvette::STATUT_EN_ATTENTE && $e->charge) {
                    $e->statut = BetonEprouvette::STATUT_SAISI;
                }
                if ($valider) {
                    if ($e->resistance === null) {
                        throw new InvalidArgumentException("L'éprouvette {$e->numero} n'a pas de résistance calculée : complétez les mesures avant de valider.");
                    }
                    $e->statut = BetonEprouvette::STATUT_VALIDE;
                    $e->valide_par = $user->id;
                    $e->valide_at = now();
                    $e->date_ecrasement ??= now()->toDateString();
                    $validees++;
                    $series[$e->beton_pv_id.'|'.$e->age_valeur.'|'.$e->age_unite] = [$e->pv, $e->age_valeur, $e->age_unite];
                }
                $e->save();
            }

            // Lot B : dès qu'une série (PV + âge) est entièrement validée, son commentaire est généré.
            $generes = [];
            foreach ($series as [$pv, $age, $unite]) {
                $c = $this->commentaires->generer($pv, $age, $unite);
                if ($c) {
                    $generes[] = ['numero_pv' => $pv->numero_pv] + $this->commentaires->pvCommentaireRow($c);
                }
            }

            return ['enregistrees' => count($items), 'validees' => $validees, 'commentaires' => $generes];
        });
    }

    private function dateEssai(mixed $datePrelevement, int $valeur, string $unite): string
    {
        $date = Carbon::parse($datePrelevement)->startOfDay();

        return ($unite === 'H' ? $date->addHours($valeur) : $date->addDays($valeur))->toDateString();
    }

    /** @return array<string, mixed> */
    private function summary(BetonPv $pv): array
    {
        $eps = $pv->eprouvettes;
        $ages = $eps->map(fn (BetonEprouvette $e) => $e->age_valeur.($e->age_unite === 'H' ? ' h' : ''))->unique()->values();

        return [
            'id' => $pv->id,
            'numero_pv' => $pv->numero_pv,
            'reference_labo' => $pv->reference_labo,
            'type_essai' => $pv->type_essai,
            'type_essai_label' => self::TYPE_LABELS[$pv->type_essai] ?? $pv->type_essai,
            'type_prelevement' => $pv->type_prelevement,
            'client' => $pv->client ? ['id' => $pv->client->id, 'name' => $pv->client->name] : null,
            'chantier' => $pv->site ? ['id' => $pv->site->id, 'name' => $pv->site->name] : null,
            'dossier_id' => $pv->dossier_id,
            'bon_commande_id' => $pv->bon_commande_id,
            'centre' => $pv->centre ? ['id' => $pv->centre->id, 'code' => $pv->centre->code] : null,
            'technicien' => $pv->technicien ? ['id' => $pv->technicien->id, 'name' => $pv->technicien->name] : null,
            'entreprise' => $pv->entreprise,
            'classe_beton' => $pv->classe_beton,
            'dimension_nominale' => $pv->dimension_nominale,
            'date_prelevement' => $pv->date_prelevement?->toDateString(),
            'heure_coulage' => $pv->heure_coulage,
            'date_reception' => $pv->date_reception?->toDateString(),
            'lieu' => $pv->lieu,
            'immeuble' => $pv->immeuble,
            'temperature_beton' => $pv->temperature_beton,
            'temperature_ambiante' => $pv->temperature_ambiante,
            'affaissement' => $pv->affaissement,
            'notes' => $pv->notes,
            'rapport_infos' => collect($pv->rapport_infos ?? [])->only(array_keys(BetonRapportService::INFOS))->all() + BetonRapportService::INFOS,
            'nombre_eprouvettes' => $eps->count(),
            'ages' => $ages->implode(' / '),
            'eprouvettes_validees' => $eps->where('statut', BetonEprouvette::STATUT_VALIDE)->count(),
        ];
    }

    /** @return array<string, mixed> */
    private function eprouvetteRow(BetonEprouvette $e, BetonPv $pv, bool $withPv = false): array
    {
        $row = [
            'id' => $e->id,
            'ordre' => $e->ordre,
            'numero' => $e->numero,
            'age_valeur' => $e->age_valeur,
            'age_unite' => $e->age_unite,
            'age_label' => $e->age_valeur.' '.$e->age_unite,
            'date_essai' => $e->date_essai?->toDateString(),
            'statut' => $e->statut,
            'moyen_diametre' => $e->moyen_diametre,
            'moyen_hauteur' => $e->moyen_hauteur,
            'masse_volumique' => $e->masse_volumique,
            'resistance' => $e->resistance,
            'etat_surface' => $e->etat_surface,
            'type_rupture' => $e->type_rupture,
            'etat_humidite' => $e->etat_humidite,
            'date_ecrasement' => $e->date_ecrasement?->toDateString(),
        ] + $e->only(BetonEprouvette::MESURES);

        if ($withPv) {
            $row += [
                'pv_id' => $pv->id,
                'numero_pv' => $pv->numero_pv,
                'reference_labo' => $pv->reference_labo,
                'dimension_nominale' => $pv->dimension_nominale,
                'classe_beton' => $pv->classe_beton,
                'technicien' => $pv->technicien?->name,
                'centre' => $pv->centre?->code,
                'client' => $pv->client?->name,
                'chantier' => $pv->site?->name,
            ];
        }

        return $row;
    }
}
