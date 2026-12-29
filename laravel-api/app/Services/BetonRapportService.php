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

    private const SIGNATAIRES_KEY = 'beton_signataires';

    /** Fonctions imprimées par défaut sous les deux signatures du rapport. */
    private const FONCTIONS = ['page1' => 'Responsable Activité Contrôle & Pilotage Technique', 'page2' => 'Chef Division Laboratoire'];

    public function __construct(
        private readonly BetonCommentaireService $commentaires,
        private readonly BetonCalculService $calcul,
        private readonly CircuitService $circuit,
    ) {}

    /**
     * Signataires des rapports par centre (clé = identifiant du centre, ou « defaut ») : pour chaque page,
     * la fonction, le nom et la date de dépôt de la signature — ce que contient le QR code de la page.
     *
     * @return array<string, array<string, array<string, string>>>
     */
    public function signataires(): array
    {
        $cfg = ModuleSetting::query()->where('module_key', self::SIGNATAIRES_KEY)->value('settings') ?? [];
        $out = [];
        foreach (['defaut' => $cfg['defaut'] ?? []] + $cfg as $centre => $pages) {
            $out[(string) $centre] = $this->signatairesNormalises((array) $pages);
        }

        return $out;
    }

    /** @param  array<string, mixed>  $data */
    public function saveSignataires(array $data): array
    {
        $cfg = [];
        foreach ($data as $centre => $pages) {
            $cfg[(string) $centre] = $this->signatairesNormalises((array) $pages);
        }
        ModuleSetting::query()->updateOrCreate(['module_key' => self::SIGNATAIRES_KEY], ['settings' => $cfg]);

        return $this->signataires();
    }

    /** Signataires applicables à un PV : ceux de son centre, complétés par les valeurs par défaut. */
    public function signatairesPour(BetonPv $pv): array
    {
        return $this->signatairesPourCentre($pv->lab_centre_group_id);
    }

    /** Signataires d'un centre (les rapports des autres essais du laboratoire s'en servent aussi). */
    public function signatairesPourCentre(?int $centreId): array
    {
        $tous = $this->signataires();
        $centre = $tous[(string) $centreId] ?? [];
        $out = [];
        foreach (['page1', 'page2'] as $page) {
            $choisi = ($centre[$page]['nom'] ?? '') !== '' || ($centre[$page]['signature'] ?? '') !== '' ? $centre[$page] : $tous['defaut'][$page];
            $out[$page] = $choisi + ['qr' => $choisi['nom'] !== ''
                ? "Fonction : {$choisi['fonction']}\nNom : {$choisi['nom']}\nDate de dépôt : ".($choisi['date_depot'] !== '' ? \Illuminate\Support\Carbon::parse($choisi['date_depot'])->format('d/m/Y') : '—')
                : null];
        }

        return $out;
    }

    /** @return array<string, array<string, string>> */
    private function signatairesNormalises(array $pages): array
    {
        $out = [];
        foreach (['page1', 'page2'] as $page) {
            $date = trim((string) ($pages[$page]['date_depot'] ?? ''));
            $out[$page] = [
                'fonction' => trim((string) ($pages[$page]['fonction'] ?? '')) ?: self::FONCTIONS[$page],
                'nom' => trim((string) ($pages[$page]['nom'] ?? '')),
                'date_depot' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ? $date : '',
                // Image de la signature (PNG ou JPEG), affichée dans la zone de signature du rapport.
                'signature' => preg_match('#^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$#', (string) ($pages[$page]['signature'] ?? '')) ? (string) $pages[$page]['signature'] : '',
            ];
        }

        return $out;
    }

    /**
     * Droits de l'utilisateur sur un rapport selon son statut dans le circuit paramétré.
     *
     * @return array<string, mixed>
     */
    public function droits(BetonPvCommentaire $r, ?User $user): array
    {
        $statut = $this->circuit->statutOuPremier('beton', $r->statut);
        $traite = $this->circuit->peutTraiter('beton', $statut['code'], $user);

        return [
            'resultats' => $statut['modification'] && $traite,
            'commentaire' => $statut['modification'] && $traite,
            'pv' => $statut['modification_pv'] && $traite,
            'imprimer' => $this->circuit->peutImprimer('beton', $statut['code'], $user),
            'traiter' => $traite,
            'transitions' => $this->circuit->transitions('beton', $statut['code'], $user),
        ];
    }

    /**
     * Un PV dont le circuit a commencé ne se modifie plus que par la personne qui traite un de ses rapports à un
     * statut autorisant la modification du PV — et plus du tout dès qu'un rapport est à un statut verrouillé.
     */
    public function peutModifierPv(BetonPv $pv, ?User $user): bool
    {
        $statuts = $pv->commentaires()->pluck('statut');
        if ($statuts->isEmpty()) {
            return true;
        }
        if ($statuts->intersect($this->circuit->codesVerrouilles('beton'))->isNotEmpty()) {
            return false;
        }

        return (bool) $user?->isLabAdmin() || $statuts->contains(fn ($st) => ($this->circuit->statut('beton', $st)['modification_pv'] ?? false)
            && $this->circuit->peutTraiter('beton', $st, $user));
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
        // Onglets : à traiter (statuts dont l'utilisateur a la charge), en cours (les autres, en consultation), clôturés.
        $finaux = $this->circuit->codesFinaux('beton');
        $traites = $this->circuit->codesTraites('beton', $filters['_user'] ?? null);
        match ($filters['onglet'] ?? '') {
            'a_traiter' => $q->whereIn('statut', $traites),
            'en_cours' => $q->whereNotIn('statut', array_merge($traites, $finaux)),
            'clotures' => $q->whereIn('statut', $finaux),
            default => null,
        };

        return $q->orderByDesc('updated_at')->limit(500)->get()->map(fn (BetonPvCommentaire $r) => $this->ligne($r));
    }

    /**
     * Statuts proposés dans le filtre d'un onglet : ceux que l'utilisateur traite (à traiter), ceux qui attendent
     * d'autres intervenants (en cours), les statuts finaux (clôturés).
     *
     * @return array<int, array{value: string, label: string}>
     */
    public function statutsOnglet(?string $onglet, ?User $user): array
    {
        $finaux = $this->circuit->codesFinaux('beton');
        $traites = $this->circuit->codesTraites('beton', $user);
        $garde = fn (array $st): bool => match ($onglet) {
            'a_traiter' => in_array($st['code'], $traites, true),
            'en_cours' => ! in_array($st['code'], $traites, true) && ! in_array($st['code'], $finaux, true),
            'clotures' => in_array($st['code'], $finaux, true),
            default => true,
        };

        return array_values(array_map(fn (array $st) => ['value' => $st['code'], 'label' => $st['libelle']],
            array_filter($this->circuit->statuts('beton'), $garde)));
    }

    /** Statut suivant du circuit pour ce rapport : la première transition vers l'avant ouverte à l'utilisateur. */
    public function statutSuivant(BetonPvCommentaire $r, User $user): ?string
    {
        $ordre = array_column($this->circuit->statuts('beton'), 'code');
        $position = array_search($this->circuit->statutOuPremier('beton', $r->statut)['code'], $ordre, true);
        $suivants = collect($this->circuit->transitions('beton', $r->statut, $user))->pluck('code')
            ->filter(fn (string $code) => array_search($code, $ordre, true) > $position)
            ->sortBy(fn (string $code) => array_search($code, $ordre, true));

        return $suivants->first();
    }

    /**
     * Validation en lot : chaque rapport sélectionné passe à son statut suivant, si l'utilisateur en a le droit.
     * Un rapport refusé n'arrête pas les autres ; le motif est rendu avec sa référence.
     *
     * @param  array<int, int>  $ids
     * @return array{traites: array<int, array<string, mixed>>, refus: array<int, array<string, mixed>>}
     */
    public function passerAuSuivant(array $ids, User $user): array
    {
        $traites = [];
        $refus = [];
        $rapports = BetonPvCommentaire::query()->with('pv')->whereIn('id', $ids)->get();
        foreach ($rapports as $r) {
            $reference = 'PV N° '.$r->pv?->numero_pv.' ('.$r->age_valeur.' '.($r->age_unite === 'H' ? 'H' : 'J').')';
            $de = $this->circuit->statutOuPremier('beton', $r->statut)['code'];
            try {
                if (! $this->circuit->peutTraiter('beton', $de, $user)) {
                    throw new InvalidArgumentException("Vous ne traitez pas le statut {$de}.");
                }
                $vers = $this->statutSuivant($r, $user);
                if ($vers === null) {
                    throw new InvalidArgumentException("Aucun statut suivant n'est paramétré après le statut {$de}.");
                }
                $this->changerStatut($r, $user, $vers);
                $traites[] = ['id' => $r->id, 'reference' => $reference, 'de' => $de, 'vers' => $vers];
            } catch (InvalidArgumentException $e) {
                $refus[] = ['id' => $r->id, 'reference' => $reference, 'message' => $e->getMessage()];
            }
        }

        return ['traites' => $traites, 'refus' => $refus];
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
        $compositionVisible = $pv->type_beton === 'compose' || $pv->type_essai === BetonPv::TYPE_CONVENANCE;
        $moyennes = $cumul->groupBy(fn (BetonEprouvette $e) => $e->age_unite.'|'.$e->age_valeur)
            ->map(fn (Collection $g) => $this->commentaires->moyenne($pv->type_essai, $g->pluck('resistance')));
        $verrous = $pv->commentaires()->whereIn('statut', $this->circuit->codesVerrouilles('beton'))->get(['age_valeur', 'age_unite'])
            ->map(fn ($c) => $c->age_unite.'|'.$c->age_valeur)->all();
        $seuil = $this->commentaires->seuilClasse($pv->classe_beton);
        $norme = self::NORMES[$pv->type_essai] ?? self::NORMES[BetonPv::TYPE_COMPRESSION];

        return $this->ligne($r) + [
            'droits' => $this->droits($r, $user),
            'signataires' => $this->signatairesPour($pv),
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
                'affaissements' => $pv->type_essai === BetonPv::TYPE_CONVENANCE ? ($pv->affaissements ?? []) : [],
                // Composition imprimée avant les résultats : béton composé, et toujours en convenance.
                'composition' => $compositionVisible ? collect(BetonPv::COMPOSITION)->map(fn ($label, $k) => [
                    'cle' => $k, 'label' => $label, 'nature' => (string) ($pv->composition[$k]['nature'] ?? ''), 'dosage' => (string) ($pv->composition[$k]['dosage'] ?? ''),
                ])->values()->all() : null,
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
                'age_label' => $e->ageLabel(),
                'serie' => $e->age_valeur.' '.($e->age_unite === 'H' ? 'H' : 'J'),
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
            throw new InvalidArgumentException($this->refus($r));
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

    /** Message de refus : statut qui n'autorise pas la modification, ou utilisateur hors des groupes du statut. */
    private function refus(BetonPvCommentaire $r): string
    {
        $statut = $this->circuit->statutOuPremier('beton', $r->statut);

        return $statut['modification']
            ? "Votre groupe ne traite pas le statut {$statut['code']} — {$statut['libelle']}."
            : "Le statut {$statut['code']} — {$statut['libelle']} n'autorise pas la modification.";
    }

    /**
     * Fait passer le rapport à un autre statut, si le circuit paramétré autorise cette transition à l'utilisateur.
     * Un statut sans droit de modification verrouille le rapport (date de verrouillage conservée).
     */
    public function changerStatut(BetonPvCommentaire $r, User $user, string $vers, ?string $note = null): BetonPvCommentaire
    {
        $de = $this->circuit->statutOuPremier('beton', $r->statut)['code'];
        if (! $this->circuit->transitionAutorisee('beton', $de, $vers, $user)) {
            throw new InvalidArgumentException("Vous ne pouvez pas faire passer ce rapport du statut {$de} au statut {$vers}.");
        }
        $cible = $this->circuit->statut('beton', $vers);
        $ordre = array_column($this->circuit->statuts('beton'), 'code');
        $avance = array_search($vers, $ordre, true) > array_search($de, $ordre, true);
        if ($avance && ! $r->texte) {
            throw new InvalidArgumentException('Renseignez le commentaire avant de valider le rapport.');
        }
        $verrou = ! $cible['modification'];
        $r->statut = $vers;
        $r->emis_at = $verrou ? now() : null;
        $r->emis_par = $verrou ? $user->id : null;
        $r->save();
        $this->journal($r, $user, $avance ? 'validation' : 'renvoi', $note, $de, $vers);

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
            throw new InvalidArgumentException($this->refus($r));
        }

        return DB::transaction(function () use ($r, $items, $user) {
            $pv = $r->pv;
            $limite = self::heures($r->age_valeur, $r->age_unite);
            $verrous = $pv->commentaires()->whereIn('statut', $this->circuit->codesVerrouilles('beton'))->get()->map(fn ($c) => $c->age_unite.'|'.$c->age_valeur)->all();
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
                    throw new InvalidArgumentException("L'éprouvette {$e->numero} appartient à un rapport verrouillé : elle n'est plus modifiable.");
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
            'statut' => $this->circuit->statutOuPremier('beton', $r->statut)['code'],
            'statut_label' => $this->circuit->statutOuPremier('beton', $r->statut)['libelle'],
            'signe' => (bool) $this->circuit->statutOuPremier('beton', $r->statut)['impression'],
            'annexe' => (bool) $r->annexe,
            'resistance_moyenne' => $r->resistance_moyenne,
            'texte' => $r->texte,
            'texte_manuel' => $r->texte_manuel,
            'date_emission' => $r->date_emission?->toDateString(),
            'emis' => ! $this->circuit->statutOuPremier('beton', $r->statut)['modification'],
        ];
    }
}
