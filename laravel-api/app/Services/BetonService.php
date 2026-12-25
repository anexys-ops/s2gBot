<?php

namespace App\Services;

use App\Models\BetonCommentaire;
use App\Models\BetonEprouvette;
use App\Models\BetonPv;
use App\Models\BetonPvCommentaire;
use App\Models\BetonReferentiel;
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

    public const CLASSES_BETON = ['B10', 'B15', 'B20', 'B25', 'B27', 'B30', 'B35', 'B40', 'B45', 'B50'];

    public const METHODES_SERRAGE = ['Tige de piquage'];

    public const TYPES_ECHANTILLON = ['Ponctuel', 'Global'];

    public const PREPARATIONS = ['A la rectifieuse', 'Par surfaçage'];

    public function __construct(
        private readonly BetonCalculService $calcul,
        private readonly LabReferenceService $references,
        private readonly BetonCommentaireService $commentaires,
        private readonly CircuitService $circuit,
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
            'natures_controle' => $this->choix(BetonPv::NATURES_CONTROLE),
            'types_beton' => $this->choix(BetonPv::TYPES_BETON),
            'affaissement_types' => $this->choix(BetonPv::AFFAISSEMENT_TYPES),
            'composition' => $this->choix(BetonPv::COMPOSITION),
            'methodes_serrage' => self::METHODES_SERRAGE,
            'types_echantillon' => self::TYPES_ECHANTILLON,
            'preparations' => self::PREPARATIONS,
            'entreprises' => $this->referentiel('entreprise'),
            'livreurs' => $this->referentiel('livreur'),
            'dimensions' => $this->referentiel('dimension'),
            'statuts_rapport' => collect($this->circuit->statuts('beton'))->map(fn ($st) => ['value' => $st['code'], 'label' => $st['libelle']])->values(),
            'lieux' => $this->commentaires->lieux(true)->pluck('libelle')->values(),
            'types_controle' => collect(BetonCommentaire::TYPES)->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values(),
            'techniciens' => User::query()->whereIn('role', User::ROLES_INTERNAL)->orderBy('name')->get(['id', 'name'])
                ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
            'centres' => LabCentreGroup::query()->where('active', true)->orderBy('sort_order')->get(['id', 'code', 'name']),
        ];
    }

    /** @return Collection<int, array{value: string, label: string}> */
    private function choix(array $labels): Collection
    {
        return collect($labels)->map(fn ($label, $value) => ['value' => (string) $value, 'label' => $label])->values();
    }

    /** @return Collection<int, string> */
    private function referentiel(string $type): Collection
    {
        return BetonReferentiel::query()->where('type', $type)->where('actif', true)->orderBy('libelle')->pluck('libelle')->values();
    }

    /** Tables de référence (entreprises, livreurs, dimensions) pour la fenêtre de gestion. */
    public function referentiels(): Collection
    {
        return BetonReferentiel::query()->orderBy('type')->orderBy('libelle')->get()
            ->map(fn (BetonReferentiel $r) => ['id' => $r->id, 'type' => $r->type, 'libelle' => $r->libelle, 'actif' => $r->actif]);
    }

    /** @param  array<string, mixed>  $data */
    public function saveReferentiel(?BetonReferentiel $r, array $data): array
    {
        $r ??= new BetonReferentiel(['type' => $data['type']]);
        $libelle = preg_replace('/\s+/u', ' ', trim((string) $data['libelle']));
        if (BetonReferentiel::query()->where('type', $r->type)->where('libelle', $libelle)->where('id', '!=', $r->id ?? 0)->exists()) {
            throw new InvalidArgumentException('Cette valeur existe déjà dans la table.');
        }
        $r->fill(['libelle' => $libelle, 'actif' => (bool) ($data['actif'] ?? true)])->save();

        return ['id' => $r->id, 'type' => $r->type, 'libelle' => $r->libelle, 'actif' => $r->actif];
    }

    /** « JJ HH MM SS » → secondes (null si la durée n'est pas saisie sous cette forme). */
    public static function dureeSecondes(?string $duree): ?int
    {
        if (! preg_match('/^\s*(\d{1,3})\D+(\d{1,2})\D+(\d{1,2})\D+(\d{1,2})\s*$/', (string) $duree, $m)) {
            return null;
        }

        return ((int) $m[1]) * 86400 + ((int) $m[2]) * 3600 + ((int) $m[3]) * 60 + (int) $m[4];
    }

    /** Date de réception proposée : prélèvement (+ heure de coulage) + durée de conservation avant démoulage. */
    public function receptionProposee(BetonPv $pv): string
    {
        $debut = Carbon::parse($pv->date_prelevement)->startOfDay();
        if ($pv->heure_coulage && preg_match('/^(\d{2}):(\d{2})/', (string) $pv->heure_coulage, $m)) {
            $debut->setTime((int) $m[1], (int) $m[2]);
        }

        return $debut->addSeconds(self::dureeSecondes($pv->rapport_infos['duree_avant_demoulage'] ?? null) ?? 0)->toDateString();
    }

    /** Un PV est verrouillé dès qu'un de ses rapports est à un statut qui n'autorise pas la modification. */
    public function verrouille(BetonPv $pv): bool
    {
        return $pv->exists && $pv->commentaires()->whereIn('statut', $this->circuit->codesVerrouilles('beton'))->exists();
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
        if (($filters['reception'] ?? '') === 'a_receptionner') {
            $q->whereNull('reception_validee_at');
        } elseif (($filters['reception'] ?? '') === 'receptionnes') {
            $q->whereNotNull('reception_validee_at');
        }
        $verrous = $this->circuit->codesVerrouilles('beton');
        $q->withCount(['commentaires as rapports_verrouilles' => fn ($w) => $w->whereIn('statut', $verrous)]);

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

        if ($pv && $this->verrouille($pv)) {
            throw new InvalidArgumentException('Ce PV est verrouillé : un de ses rapports est à un statut qui n’autorise plus la modification.');
        }

        return DB::transaction(function () use ($pv, $data, $ages, $user) {
            $creating = $pv === null;
            $pv ??= new BetonPv(['created_by' => $user->id]);
            // Tant que la date de réception n'a pas été corrigée à la main, elle suit le calcul automatique.
            $receptionAuto = $creating || $pv->date_reception === null || $pv->date_reception->toDateString() === $this->receptionProposee($pv);
            $pv->fill(collect($data)->except(['eprouvettes', 'rapport_infos', 'composition', 'imputations', 'affaissements'])->all());
            if (array_key_exists('rapport_infos', $data)) {
                $pv->rapport_infos = collect($data['rapport_infos'] ?? [])->only(array_keys(BetonRapportService::INFOS))
                    ->map(fn ($v) => trim((string) $v))->all() ?: null;
            }
            if (! $pv->entreprise && $pv->client_id) {
                $pv->entreprise = $pv->client()->value('name');
            }
            if (! $pv->classe_beton_rapport) {
                $pv->classe_beton_rapport = $pv->classe_beton;
            }
            // La composition se saisit pour un béton composé, et toujours en convenance ; sinon le tableau est grisé.
            $avecComposition = $pv->type_beton === 'compose' || $pv->type_essai === BetonPv::TYPE_CONVENANCE;
            if (array_key_exists('composition', $data) || ! $avecComposition) {
                $pv->composition = ! $avecComposition ? null : (collect($data['composition'] ?? [])->only(array_keys(BetonPv::COMPOSITION))
                    ->map(fn ($l) => ['nature' => trim((string) ($l['nature'] ?? '')), 'dosage' => trim((string) ($l['dosage'] ?? ''))])
                    ->filter(fn ($l) => $l['nature'] !== '' || $l['dosage'] !== '')->all() ?: null);
            }
            if (array_key_exists('imputations', $data)) {
                $pv->imputations = collect($data['imputations'] ?? [])
                    ->map(fn ($l) => ['lieu' => trim((string) ($l['lieu'] ?? '')), 'immeuble' => trim((string) ($l['immeuble'] ?? ''))])
                    ->filter(fn ($l) => $l['lieu'] !== '' || $l['immeuble'] !== '')->values()->all() ?: null;
                $pv->immeuble = $pv->imputations[0]['immeuble'] ?? null ?: null;
            }
            // Suivi des essais d'affaissement : une ligne par ST, uniquement en convenance.
            if ($pv->type_essai !== BetonPv::TYPE_CONVENANCE) {
                $pv->nombre_st = null;
                $pv->affaissements = null;
            } elseif (array_key_exists('affaissements', $data) || array_key_exists('nombre_st', $data)) {
                $saisies = array_values($data['affaissements'] ?? $pv->affaissements ?? []);
                $pv->affaissements = collect(range(1, max(0, (int) $pv->nombre_st)))->map(fn ($n) => [
                    'st' => trim((string) ($saisies[$n - 1]['st'] ?? '')) ?: 'ST'.$n,
                    'heure' => trim((string) ($saisies[$n - 1]['heure'] ?? '')),
                    'affaissement' => trim((string) ($saisies[$n - 1]['affaissement'] ?? '')),
                ])->all() ?: null;
            }
            if ($creating && ! $pv->reference_labo) {
                $pv->reference_labo = $this->references->next('BET', (int) Carbon::parse($pv->date_prelevement)->format('Y'));
            }
            if ($receptionAuto && $pv->reception_validee_at === null && empty($data['date_reception'])) {
                $pv->date_reception = $this->receptionProposee($pv);
            }
            $pv->save();

            $existing = $pv->eprouvettes()->get()->keyBy('ordre');
            foreach ($ages as $i => $age) {
                $ordre = $i + 1;
                $valeur = max(0, (int) ($age['age_valeur'] ?? 0));
                $unite = strtoupper((string) ($age['age_unite'] ?? 'J')) === 'H' ? 'H' : 'J';
                $heures = $unite === 'H' ? 0 : max(0, (int) ($age['age_heures'] ?? 0));
                // Un âge saisi en heures seulement (0 j 16 h) reste une série « 16 H ».
                if ($unite === 'J' && $valeur === 0 && $heures > 0) {
                    [$valeur, $unite, $heures] = [$heures, 'H', 0];
                }
                $attrs = [
                    'numero' => $pv->numero_pv.'/'.$ordre,
                    'age_valeur' => $valeur,
                    'age_unite' => $unite,
                    'age_heures' => $heures,
                    'date_essai' => $this->dateEssai($pv, $valeur, $unite, $heures),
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
     * Valide la réception de plusieurs PV après vérification des dates (ou la rouvre avec $annuler).
     *
     * @param  array<int, int>  $ids
     */
    public function validerReception(array $ids, User $user, bool $annuler = false): int
    {
        $pvs = BetonPv::query()->whereIn('id', $ids)->get();
        foreach ($pvs as $pv) {
            if (! $annuler && ! $pv->date_reception) {
                throw new InvalidArgumentException("Le PV {$pv->numero_pv} n'a pas de date de réception.");
            }
            $pv->update($annuler
                ? ['reception_validee_at' => null, 'reception_validee_par' => null]
                : ['reception_validee_at' => $pv->reception_validee_at ?? now(), 'reception_validee_par' => $pv->reception_validee_par ?? $user->id]);
        }

        return $pvs->count();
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
                // La compression antidatée (CPDT) a son propre volet : elle ne se mélange pas aux compressions courantes.
                if ($type === BetonPv::TYPE_COMPRESSION) {
                    $w->where('antidate', ! empty($filters['antidate']));
                }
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

    /** Date d'essai = prélèvement + âge. Dès que l'âge compte des heures, on part de l'heure de coulage. */
    private function dateEssai(BetonPv $pv, int $valeur, string $unite, int $heures = 0): string
    {
        $date = Carbon::parse($pv->date_prelevement)->startOfDay();
        if (($unite === 'H' || $heures > 0) && preg_match('/^(\d{2}):(\d{2})/', (string) $pv->heure_coulage, $m)) {
            $date->setTime((int) $m[1], (int) $m[2]);
        }

        return ($unite === 'H' ? $date->addHours($valeur) : $date->addDays($valeur)->addHours($heures))->toDateString();
    }

    /** @return array<string, mixed> */
    private function summary(BetonPv $pv): array
    {
        $eps = $pv->eprouvettes;
        $ages = $eps->map(fn (BetonEprouvette $e) => $e->age_valeur.($e->age_unite === 'H' ? ' h' : '').($e->age_unite !== 'H' && $e->age_heures > 0 ? ' j '.$e->age_heures.' h' : ''))->unique()->values();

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
            'classe_beton_rapport' => $pv->classe_beton_rapport ?? $pv->classe_beton,
            'antidate' => (bool) $pv->antidate,
            'nature_controle' => $pv->nature_controle,
            'type_beton' => $pv->type_beton,
            'composition' => $pv->composition ?? (object) [],
            'nombre_st' => $pv->nombre_st,
            'affaissements' => $pv->affaissements ?? [],
            'affaissement_type' => $pv->affaissement_type,
            'imputations' => $pv->imputations ?? [],
            'reception_proposee' => $this->receptionProposee($pv),
            'reception_validee' => $pv->reception_validee_at !== null,
            'reception_validee_le' => $pv->reception_validee_at?->toDateString(),
            'verrouille' => ($pv->rapports_verrouilles ?? null) !== null ? $pv->rapports_verrouilles > 0 : $this->verrouille($pv),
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
            'age_heures' => (int) $e->age_heures,
            'age_label' => $e->ageLabel(),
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
                'classe_beton_rapport' => $pv->classe_beton_rapport ?? $pv->classe_beton,
                'technicien' => $pv->technicien?->name,
                'centre' => $pv->centre?->code,
                'client' => $pv->client?->name,
                'chantier' => $pv->site?->name,
            ];
        }

        return $row;
    }
}
