<?php

namespace App\Services;

use App\Models\BetonEprouvette;
use App\Models\BetonPv;
use App\Models\BetonPvCommentaire;
use App\Models\BetonRapportHistorique;
use App\Models\ModuleSetting;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Contrôle de béton — lots C et D : rapports par PV et par âge (avec statistiques et évolution),
 * récapitulatif des résultats d'écrasement et vue des lieux de prélèvement.
 */
class BetonRapportService
{
    /** Informations de confection / conservation imprimées sur le rapport, avec leur valeur par défaut. */
    public const INFOS = [
        'fournisseur' => '',
        'numero_bl' => '',
        'type_echantillon' => 'Ponctuel',
        'methode_serrage' => 'Tige de piquage',
        'confectionne_par' => 'S2G',
        'conservation_avant_demoulage' => 'Sable humide',
        'conservation_apres_demoulage' => 'Sable humide',
        'duree_avant_demoulage' => '',
        'duree_apres_demoulage' => '',
        'plage_temperature' => '',
        'mode_conservation_labo' => 'Humidité >= 95% et T°=20°± 2°C',
        'preparation_faces' => 'A la rectifieuse',
        'temperature_essai' => '',
    ];

    private const NORMES = [
        BetonPv::TYPE_COMPRESSION => ['essai' => 'NM EN 12390-3 (2021)', 'libelle' => 'Résistance à la compression', 'arrondi' => '0.1'],
        BetonPv::TYPE_CONVENANCE => ['essai' => 'NM EN 12390-3 (2021)', 'libelle' => 'Résistance à la compression', 'arrondi' => '0.1'],
        BetonPv::TYPE_FENDAGE => ['essai' => 'NM EN 12390-6 (2021)', 'libelle' => 'Résistance à la traction par fendage', 'arrondi' => '0.05'],
        BetonPv::TYPE_FLEXION => ['essai' => 'NM EN 12390-5 (2021)', 'libelle' => 'Résistance à la flexion', 'arrondi' => '0.1'],
    ];

    /** Étapes du circuit auxquelles une personne doit être affectée (30 = verrouillé, plus personne ne modifie). */
    public const ETAPES = ['01', '10', '20'];

    private const CIRCUIT_KEY = 'beton_circuit';

    public function __construct(
        private readonly BetonCommentaireService $commentaires,
        private readonly BetonCalculService $calcul,
    ) {}

    /**
     * Personnes affectées à chaque étape du circuit (identifiants d'utilisateurs).
     *
     * @return array<string, array<int, int>>
     */
    public function circuit(): array
    {
        $cfg = ModuleSetting::query()->where('module_key', self::CIRCUIT_KEY)->value('settings') ?? [];

        return collect(self::ETAPES)->mapWithKeys(fn ($e) => [$e => array_values(array_map('intval', (array) ($cfg[$e] ?? [])))])->all();
    }

    /** @param  array<string, mixed>  $data */
    public function saveCircuit(array $data): array
    {
        $cfg = collect(self::ETAPES)->mapWithKeys(fn ($e) => [$e => array_values(array_unique(array_map('intval', (array) ($data[$e] ?? []))))])->all();
        ModuleSetting::query()->updateOrCreate(['module_key' => self::CIRCUIT_KEY], ['settings' => $cfg]);

        return $cfg;
    }

    /**
     * Qui intervient à une étape : l'administration du laboratoire toujours ; sinon les personnes affectées à l'étape,
     * ou les responsables tant que personne n'y est affecté.
     */
    public function peutAgir(?User $user, string $statut): bool
    {
        if (! $user || ! in_array($statut, self::ETAPES, true)) {
            return false;
        }
        if ($user->isLabAdmin()) {
            return true;
        }
        $affectes = $this->circuit()[$statut];

        return $affectes !== [] ? in_array($user->id, $affectes, true) : $user->isResponsable();
    }

    /**
     * Droits de l'utilisateur sur un rapport selon son statut.
     *
     * @return array<string, bool>
     */
    public function droits(BetonPvCommentaire $r, ?User $user): array
    {
        $agit = $this->peutAgir($user, $r->statut);

        return [
            'resultats' => $agit,
            'commentaire' => $agit,
            'pv' => $agit && in_array($r->statut, ['10', '20'], true),
            'avancer' => $agit,
            'reculer' => ($agit && $r->statut !== '01') || ($r->statut === '30' && $this->peutAgir($user, '20')),
            'imprimer' => $r->statut === '30',
        ];
    }

    /** Un PV dont le circuit a commencé ne se modifie plus que par la personne chargée d'un de ses rapports à l'étape 10 ou 20 (jamais au statut 30). */
    public function peutModifierPv(BetonPv $pv, ?User $user): bool
    {
        $statuts = $pv->commentaires()->pluck('statut');
        if ($statuts->isEmpty()) {
            return true;
        }

        if ($statuts->contains('30')) {
            return false;
        }

        return (bool) $user?->isLabAdmin() || $statuts->contains(fn ($st) => in_array($st, ['10', '20'], true) && $this->peutAgir($user, $st));
    }

    private function journal(BetonPvCommentaire $r, ?User $user, string $action, ?string $detail = null, ?string $de = null, ?string $vers = null): void
    {
        BetonRapportHistorique::query()->create(['beton_pv_commentaire_id' => $r->id, 'user_id' => $user?->id, 'action' => $action,
            'de' => $de, 'vers' => $vers, 'detail' => $detail, 'created_at' => now()]);
    }

    private static function heures(int $valeur, string $unite): int
    {
        return $unite === 'H' ? $valeur : $valeur * 24;
    }

    /** @return array<string, string> */
    public function infos(BetonPv $pv): array
    {
        $saisies = collect($pv->rapport_infos ?? [])->only(array_keys(self::INFOS))->map(fn ($v) => (string) $v)->all();

        return $saisies + self::INFOS;
    }

    /**
     * Liste des rapports : un par PV et par âge, dès que la série est entièrement validée.
     *
     * @param  array<string, mixed>  $filters
     */
    public function liste(array $filters): Collection
    {
        $q = BetonPvCommentaire::query()->with(['pv.client:id,name', 'pv.site:id,name'])
            ->whereHas('pv', function ($w) use ($filters) {
                $this->filtrerPv($w, $filters);
            });
        if (! empty($filters['statut'])) {
            $q->where('statut', $filters['statut']);
        }

        return $q->orderByDesc('updated_at')->limit(500)->get()->map(fn (BetonPvCommentaire $r) => $this->ligne($r));
    }

    /** @return array<string, mixed> */
    public function detail(BetonPvCommentaire $r, ?User $user = null): array
    {
        $pv = $r->pv()->with(['client', 'site:id,name', 'technicien:id,name', 'eprouvettes'])->firstOrFail();
        $serie = $pv->eprouvettes->where('age_valeur', $r->age_valeur)->where('age_unite', $r->age_unite)->values();
        // Rapport cumulatif : toutes les éprouvettes écrasées d'âge inférieur ou égal à l'âge du rapport.
        $limite = self::heures($r->age_valeur, $r->age_unite);
        $cumul = $pv->eprouvettes
            ->filter(fn (BetonEprouvette $e) => self::heures($e->age_valeur, $e->age_unite) <= $limite
                && ($e->statut === BetonEprouvette::STATUT_VALIDE || ($e->age_valeur === $r->age_valeur && $e->age_unite === $r->age_unite)))
            ->sortBy(fn (BetonEprouvette $e) => [self::heures($e->age_valeur, $e->age_unite), $e->ordre])->values();
        $moyennes = $cumul->groupBy(fn (BetonEprouvette $e) => $e->age_unite.'|'.$e->age_valeur)
            ->map(fn (Collection $g) => $this->commentaires->moyenne($pv->type_essai, $g->pluck('resistance')));
        $verrous = $pv->commentaires()->where('statut', '30')->get(['age_valeur', 'age_unite'])
            ->map(fn ($c) => $c->age_unite.'|'.$c->age_valeur)->all();
        $seuil = $this->commentaires->seuilClasse($pv->classe_beton);
        $norme = self::NORMES[$pv->type_essai] ?? self::NORMES[BetonPv::TYPE_COMPRESSION];

        // Visas : la dernière personne ayant validé chaque étape (affichés sur le rapport une fois au statut 30).
        $visas = $r->historiques()->where('action', 'validation')->with('user:id,name')->get()->unique('de')
            ->mapWithKeys(fn (BetonRapportHistorique $h) => ['e'.$h->de => ['nom' => $h->user?->name, 'le' => $h->created_at?->toDateString()]]);

        return $this->ligne($r) + [
            'droits' => $this->droits($r, $user),
            'visas' => ['laboratoire' => $visas['e01'] ?? null, 'controle' => $visas['e10'] ?? null, 'direction' => $visas['e20'] ?? null],
            'historique' => $r->historiques()->with('user:id,name')->limit(60)->get()->map(fn (BetonRapportHistorique $h) => [
                'id' => $h->id, 'action' => $h->action, 'de' => $h->de, 'vers' => $h->vers, 'detail' => $h->detail,
                'par' => $h->user?->name, 'le' => $h->created_at?->toIso8601String(),
            ])->values(),
            'pv' => [
                'id' => $pv->id,
                'classe_beton' => $pv->classe_beton,
                'nature_controle' => BetonPv::NATURES_CONTROLE[$pv->nature_controle] ?? $pv->nature_controle,
                'type_beton' => BetonPv::TYPES_BETON[$pv->type_beton] ?? $pv->type_beton,
                'affaissement_type' => $pv->affaissement_type,
                'affaissements' => $pv->affaissements ?? [],
                'imputations' => $pv->imputations ?? [],
                'code_client' => $pv->client?->prolab_code,
                'type_prelevement' => $pv->type_prelevement,
                'dimension_nominale' => $pv->dimension_nominale,
                'date_reception' => $pv->date_reception?->toDateString(),
                'heure_coulage' => $pv->heure_coulage ? substr((string) $pv->heure_coulage, 0, 5) : null,
                'temperature_beton' => $pv->temperature_beton,
                'temperature_ambiante' => $pv->temperature_ambiante,
                'affaissement' => $pv->affaissement,
                'technicien' => $pv->technicien?->name,
                'nombre_eprouvettes' => $pv->eprouvettes->count(),
                'infos' => $this->infos($pv),
            ],
            'norme' => $norme,
            'seuil' => $seuil,
            'eprouvettes' => $cumul->map(fn (BetonEprouvette $e) => [
                'id' => $e->id,
                'numero' => $e->numero,
                // Date d'essai prévue (prélèvement + âge), et non la date de saisie de l'écrasement.
                'date_essai' => $e->date_essai?->toDateString(),
                'age_valeur' => $e->age_valeur,
                'age_unite' => $e->age_unite,
                'age_label' => $e->age_valeur.' '.($e->age_unite === 'H' ? 'H' : 'J'),
                'courant' => $e->age_valeur === $r->age_valeur && $e->age_unite === $r->age_unite,
                'moyenne' => $moyennes[$e->age_unite.'|'.$e->age_valeur] ?? null,
                'verrouille' => in_array($e->age_unite.'|'.$e->age_valeur, $verrous, true),
                'etat_surface' => $e->etat_surface,
                'masse' => $e->masse,
                'd1' => $e->d1, 'd2' => $e->d2, 'd3' => $e->d3, 'd4' => $e->d4, 'd5' => $e->d5, 'd6' => $e->d6,
                'h1' => $e->h1, 'h2' => $e->h2, 'h3' => $e->h3,
                'diametre' => $e->moyen_diametre ?? $e->d1,
                'hauteur' => $e->moyen_hauteur ?? $e->h1,
                'masse_volumique' => $e->masse_volumique,
                'charge' => $e->charge,
                'type_rupture' => $e->type_rupture,
                'etat_humidite' => $e->etat_humidite,
                'resistance' => $e->resistance,
            ])->values(),
            'statistiques' => $this->statistiques($serie->pluck('resistance'), $seuil),
            'masse_volumique_moyenne' => $serie->whereNotNull('masse_volumique')->isNotEmpty()
                ? (int) (round($serie->whereNotNull('masse_volumique')->avg('masse_volumique') / 10) * 10) : null,
            'evolution' => $this->evolution($pv),
        ];
    }

    /** @param  array<string, mixed>  $data */
    public function modifier(BetonPvCommentaire $r, array $data, ?User $user = null): BetonPvCommentaire
    {
        if (! $this->droits($r, $user)['commentaire']) {
            throw new InvalidArgumentException($r->statut === '30'
                ? 'Ce rapport est au statut 30 : il est verrouillé.'
                : 'Vous n’intervenez pas à cette étape de validation du rapport.');
        }
        if (array_key_exists('annexe', $data)) {
            $r->annexe = (bool) $data['annexe'];
        }
        if (array_key_exists('texte', $data) && trim((string) $data['texte']) !== trim((string) $r->texte)) {
            $this->journal($r, $user, 'commentaire', 'Commentaire modifié');
        }
        if (array_key_exists('texte', $data)) {
            $texte = trim((string) $data['texte']);
            $r->texte = $texte !== '' ? $texte : null;
            $r->texte_manuel = true;
        }
        if (array_key_exists('date_emission', $data)) {
            $r->date_emission = $data['date_emission'] ?: null;
        }
        $r->save();

        return $r;
    }

    /** Remet le commentaire automatique (abandonne la correction manuelle). */
    public function regenerer(BetonPvCommentaire $r, ?User $user = null): BetonPvCommentaire
    {
        if (! $this->droits($r, $user)['commentaire']) {
            throw new InvalidArgumentException('Vous ne pouvez pas modifier le commentaire à cette étape.');
        }
        $r->update(['texte_manuel' => false]);

        return $this->commentaires->generer($r->pv, $r->age_valeur, $r->age_unite) ?? $r;
    }

    /**
     * Fait avancer le rapport d'une étape (01 → 10 → 20 → 30) ou le renvoie à l'étape précédente.
     * Au statut 30, le rapport est verrouillé, signé et imprimable.
     */
    public function changerStatut(BetonPvCommentaire $r, User $user, bool $avancer = true, ?string $note = null): BetonPvCommentaire
    {
        $ordre = array_map('strval', array_keys(BetonPvCommentaire::STATUTS));
        $i = array_search($r->statut, $ordre, true);
        $droits = $this->droits($r, $user);
        if ($avancer) {
            if (! $droits['avancer']) {
                throw new InvalidArgumentException($r->statut === '30' ? 'Ce rapport est déjà au statut 30.' : 'Vous n’intervenez pas à cette étape de validation du rapport.');
            }
            if (! $r->texte) {
                throw new InvalidArgumentException('Renseignez le commentaire avant de valider le rapport.');
            }
            $vers = $ordre[$i + 1];
        } else {
            if (! $droits['reculer']) {
                throw new InvalidArgumentException('Vous ne pouvez pas renvoyer ce rapport à l’étape précédente.');
            }
            $vers = $ordre[$i - 1];
        }
        $de = $r->statut;
        $r->statut = $vers;
        $r->emis_at = $vers === '30' ? now() : null;
        $r->emis_par = $vers === '30' ? $user->id : null;
        $r->save();
        $this->journal($r, $user, $avancer ? 'validation' : 'renvoi', $note, $de, $vers);

        return $r;
    }

    /**
     * Correction des résultats d'écrasement depuis le rapport (étapes 01, 10 et 20) : les calculs, la moyenne et le
     * commentaire automatique sont refaits, et la correction est journalisée.
     *
     * @param  array<int, array<string, mixed>>  $items
     */
    public function corrigerResultats(BetonPvCommentaire $r, array $items, User $user): BetonPvCommentaire
    {
        if (! $this->droits($r, $user)['resultats']) {
            throw new InvalidArgumentException($r->statut === '30'
                ? 'Ce rapport est au statut 30 : les résultats ne sont plus modifiables.'
                : 'Vous n’intervenez pas à cette étape de validation du rapport.');
        }

        return DB::transaction(function () use ($r, $items, $user) {
            $pv = $r->pv;
            $limite = self::heures($r->age_valeur, $r->age_unite);
            $verrous = $pv->commentaires()->where('statut', '30')->get()->map(fn ($c) => $c->age_unite.'|'.$c->age_valeur)->all();
            $rows = $pv->eprouvettes()->whereIn('id', collect($items)->pluck('id')->all())->lockForUpdate()->get()->keyBy('id');
            $ages = [];
            $details = [];
            foreach ($items as $item) {
                /** @var BetonEprouvette|null $e */
                $e = $rows->get((int) ($item['id'] ?? 0));
                if (! $e || self::heures($e->age_valeur, $e->age_unite) > $limite) {
                    throw new InvalidArgumentException('Cette éprouvette ne fait pas partie du rapport.');
                }
                if (in_array($e->age_unite.'|'.$e->age_valeur, $verrous, true)) {
                    throw new InvalidArgumentException("L'éprouvette {$e->numero} appartient à un rapport au statut 30 : elle est verrouillée.");
                }
                $avant = $e->only([...BetonEprouvette::MESURES, 'type_rupture', 'etat_surface', 'etat_humidite']);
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
                $e->fill($this->calcul->calculer($pv->type_essai, $e->only(BetonEprouvette::MESURES)));
                if ($e->resistance === null) {
                    throw new InvalidArgumentException("L'éprouvette {$e->numero} n'a plus de résistance calculée : complétez les mesures.");
                }
                $change = collect($e->only(array_keys($avant)))->filter(fn ($v, $k) => (string) $v !== (string) $avant[$k])
                    ->map(fn ($v, $k) => $k.' '.($avant[$k] ?? '—').' → '.($v ?? '—'))->implode(', ');
                if ($change !== '') {
                    $e->save();
                    $details[] = $e->numero.' : '.$change;
                    $ages[$e->age_unite.'|'.$e->age_valeur] = [$e->age_valeur, $e->age_unite];
                }
            }
            foreach ($ages as [$age, $unite]) {
                $this->commentaires->generer($pv, $age, $unite);
            }
            if ($details !== []) {
                $this->journal($r, $user, 'resultats', implode(' ; ', $details));
            }

            return $r->fresh();
        });
    }

    /**
     * Récapitulatif béton : un PV par ligne, EP1…EPn et moyenne pour chaque âge, plus les indicateurs de la sélection.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function recap(array $filters): array
    {
        $pvs = BetonPv::query()->with(['client:id,name', 'site:id,name', 'eprouvettes'])
            ->where(fn ($w) => $this->filtrerPv($w, $filters))
            ->orderBy('date_prelevement')->orderBy('numero_pv')->limit(1000)->get();

        $lignes = $pvs->map(function (BetonPv $pv) {
            $seuil = $this->commentaires->seuilClasse($pv->classe_beton);
            $ages = $pv->eprouvettes->groupBy(fn (BetonEprouvette $e) => $e->age_unite.str_pad((string) $e->age_valeur, 5, '0', STR_PAD_LEFT))
                ->sortKeys()->map(function (Collection $serie) use ($pv) {
                    $valides = $serie->where('statut', BetonEprouvette::STATUT_VALIDE);
                    $first = $serie->first();

                    return [
                        'age_valeur' => $first->age_valeur,
                        'age_unite' => $first->age_unite,
                        'age_label' => $first->age_valeur.($first->age_unite === 'H' ? ' h' : ''),
                        'date_essai' => $first->date_essai?->toDateString(),
                        'valeurs' => $serie->map(fn (BetonEprouvette $e) => $e->statut === BetonEprouvette::STATUT_VALIDE ? $e->resistance : null)->values(),
                        'moyenne' => $valides->count() === $serie->count() ? $this->commentaires->moyenne($pv->type_essai, $valides->pluck('resistance')) : null,
                    ];
                })->values();
            $a28 = $ages->first(fn ($a) => $a['age_valeur'] === 28 && $a['age_unite'] === 'J');

            return [
                'id' => $pv->id,
                'numero_pv' => $pv->numero_pv,
                'date_prelevement' => $pv->date_prelevement?->toDateString(),
                'type_essai' => $pv->type_essai,
                'type_essai_label' => BetonService::TYPE_LABELS[$pv->type_essai] ?? $pv->type_essai,
                'type_prelevement' => $pv->type_prelevement,
                'client' => $pv->client?->name,
                'chantier' => $pv->site?->name,
                'entreprise' => $pv->entreprise,
                'classe_beton' => $pv->classe_beton,
                'seuil' => $seuil,
                'lieu' => trim(implode(' — ', array_filter([$pv->lieu, $pv->immeuble]))),
                'ages' => $ages,
                'moyenne_28' => $a28['moyenne'] ?? null,
                'conforme_28' => ($a28['moyenne'] ?? null) !== null && $seuil !== null ? $a28['moyenne'] >= $seuil : null,
            ];
        })->values();

        $avec28 = $lignes->whereNotNull('moyenne_28');
        $juges = $lignes->whereNotNull('conforme_28');

        return [
            'data' => $lignes,
            'max_ages' => (int) ($lignes->max(fn ($l) => count($l['ages'])) ?? 0),
            'max_eprouvettes' => (int) ($lignes->max(fn ($l) => collect($l['ages'])->max(fn ($a) => count($a['valeurs']))) ?? 0),
            'indicateurs' => [
                'pvs' => $lignes->count(),
                'eprouvettes' => $pvs->sum(fn (BetonPv $pv) => $pv->eprouvettes->count()),
                'eprouvettes_validees' => $pvs->sum(fn (BetonPv $pv) => $pv->eprouvettes->where('statut', BetonEprouvette::STATUT_VALIDE)->count()),
                'pvs_28' => $avec28->count(),
                'conformes_28' => $juges->where('conforme_28', true)->count(),
                'non_conformes_28' => $juges->where('conforme_28', false)->count(),
                'taux_conformite' => $juges->count() > 0 ? round($juges->where('conforme_28', true)->count() / $juges->count() * 100, 1) : null,
                'statistiques_28' => $this->statistiques($avec28->pluck('moyenne_28'), null),
            ],
            'par_classe' => $lignes->groupBy(fn ($l) => $this->commentaires->classeNormalisee($l['classe_beton']) ?: '—')
                ->map(function (Collection $g, string $classe) {
                    $m28 = $g->whereNotNull('moyenne_28');
                    $juges = $g->whereNotNull('conforme_28');

                    return [
                        'classe' => $classe,
                        'pvs' => $g->count(),
                        'pvs_28' => $m28->count(),
                        'conformes' => $juges->where('conforme_28', true)->count(),
                        'non_conformes' => $juges->where('conforme_28', false)->count(),
                    ] + $this->statistiques($m28->pluck('moyenne_28'), $g->first()['seuil']);
                })->sortKeys(SORT_NATURAL)->values(),
        ];
    }

    /**
     * Lieux de prélèvement d'un client / projet : chaque PV avec sa date, son lieu et son immeuble.
     *
     * @param  array<string, mixed>  $filters
     */
    public function lieux(array $filters): Collection
    {
        return BetonPv::query()->with(['client:id,name', 'site:id,name', 'eprouvettes'])
            ->where(fn ($w) => $this->filtrerPv($w, $filters))
            ->orderBy('date_prelevement')->orderBy('numero_pv')->limit(1000)->get()
            ->map(fn (BetonPv $pv) => [
                'id' => $pv->id,
                'numero_pv' => $pv->numero_pv,
                'date_prelevement' => $pv->date_prelevement?->toDateString(),
                'client' => $pv->client?->name,
                'chantier' => $pv->site?->name,
                'lieu' => $pv->lieu,
                'immeuble' => $pv->immeuble,
                'classe_beton' => $pv->classe_beton,
                'type_essai_label' => BetonService::TYPE_LABELS[$pv->type_essai] ?? $pv->type_essai,
                'nombre_eprouvettes' => $pv->eprouvettes->count(),
                'eprouvettes_validees' => $pv->eprouvettes->where('statut', BetonEprouvette::STATUT_VALIDE)->count(),
                'resultats' => collect($this->evolution($pv))->whereNotNull('moyenne')
                    ->map(fn ($p) => $p['age_label'].' : '.$p['moyenne'].' MPa')->implode(' · '),
            ])->values();
    }

    /**
     * Indicateurs d'une série de résistances : effectif, extrêmes, moyenne, écart-type, coefficient de variation.
     *
     * @return array<string, float|int|null>
     */
    public function statistiques(iterable $valeurs, ?float $seuil): array
    {
        $v = collect($valeurs)->filter(fn ($x) => $x !== null)->map(fn ($x) => (float) $x)->values();
        $n = $v->count();
        if ($n === 0) {
            return ['n' => 0, 'min' => null, 'max' => null, 'moyenne' => null, 'ecart_type' => null, 'cv' => null, 'etendue' => null, 'ratio_classe' => null];
        }
        $moy = $v->avg();
        $ecart = $n > 1 ? sqrt($v->sum(fn ($x) => ($x - $moy) ** 2) / ($n - 1)) : 0.0;

        return [
            'n' => $n,
            'min' => round($v->min(), 2),
            'max' => round($v->max(), 2),
            'moyenne' => round($moy, 2),
            'ecart_type' => round($ecart, 2),
            'cv' => $moy > 0 ? round($ecart / $moy * 100, 1) : null,
            'etendue' => round($v->max() - $v->min(), 2),
            'ratio_classe' => $seuil ? round($moy / $seuil * 100, 1) : null,
        ];
    }

    /**
     * Évolution de la résistance d'un PV : une valeur par âge (moyenne dès que la série est validée).
     *
     * @return array<int, array<string, mixed>>
     */
    private function evolution(BetonPv $pv): array
    {
        return $pv->eprouvettes->groupBy(fn (BetonEprouvette $e) => $e->age_unite.'|'.$e->age_valeur)
            ->map(function (Collection $serie) use ($pv) {
                $first = $serie->first();
                $valides = $serie->where('statut', BetonEprouvette::STATUT_VALIDE);

                return [
                    'age_valeur' => $first->age_valeur,
                    'age_unite' => $first->age_unite,
                    'age_label' => $first->age_valeur.' '.($first->age_unite === 'H' ? 'h' : 'j'),
                    'jours' => $first->age_unite === 'H' ? round($first->age_valeur / 24, 2) : $first->age_valeur,
                    'valeurs' => $valides->pluck('resistance')->values(),
                    'moyenne' => $valides->count() === $serie->count() ? $this->commentaires->moyenne($pv->type_essai, $valides->pluck('resistance')) : null,
                ];
            })->sortBy('jours')->values()->all();
    }

    /** @param  array<string, mixed>  $filters */
    private function filtrerPv($q, array $filters): void
    {
        foreach (['client_id', 'site_id'] as $k) {
            if (! empty($filters[$k])) {
                $q->where($k, (int) $filters[$k]);
            }
        }
        foreach (['type_essai', 'type_prelevement', 'entreprise'] as $k) {
            if (! empty($filters[$k])) {
                $q->where($k, $filters[$k]);
            }
        }
        if (array_key_exists('antidate', $filters) && $filters['antidate'] !== null && $filters['antidate'] !== '') {
            $q->where('antidate', (bool) $filters['antidate']);
        }
        if (! empty($filters['du'])) {
            $q->whereDate('date_prelevement', '>=', $filters['du']);
        }
        if (! empty($filters['au'])) {
            $q->whereDate('date_prelevement', '<=', $filters['au']);
        }
        if (! empty($filters['numero'])) {
            $q->where('numero_pv', 'like', '%'.trim((string) $filters['numero']).'%');
        }
    }

    /** @return array<string, mixed> */
    private function ligne(BetonPvCommentaire $r): array
    {
        $pv = $r->pv;
        $age = $r->age_valeur.' '.($r->age_unite === 'H' ? 'H' : 'J');

        return [
            'id' => $r->id,
            'reference' => 'PV N° '.$pv->numero_pv.' ('.$age.')',
            'numero_pv' => $pv->numero_pv,
            'age_valeur' => $r->age_valeur,
            'age_unite' => $r->age_unite,
            'age_label' => $age,
            'type_essai' => $pv->type_essai,
            'type_essai_label' => BetonService::TYPE_LABELS[$pv->type_essai] ?? $pv->type_essai,
            'client' => $pv->client?->name,
            'chantier' => $pv->site?->name,
            'entreprise' => $pv->entreprise,
            'classe_beton' => $pv->classe_beton_rapport ?: $pv->classe_beton,
            'antidate' => (bool) $pv->antidate,
            'lieu' => $pv->lieu,
            'date_prelevement' => $pv->date_prelevement?->toDateString(),
            'statut' => $r->statut,
            'statut_label' => BetonPvCommentaire::STATUTS[$r->statut] ?? $r->statut,
            'annexe' => (bool) $r->annexe,
            'resistance_moyenne' => $r->resistance_moyenne,
            'texte' => $r->texte,
            'texte_manuel' => $r->texte_manuel,
            'date_emission' => $r->date_emission?->toDateString(),
            'emis' => $r->statut === '30',
        ];
    }
}
