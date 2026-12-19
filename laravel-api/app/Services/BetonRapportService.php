<?php

namespace App\Services;

use App\Models\BetonEprouvette;
use App\Models\BetonPv;
use App\Models\BetonPvCommentaire;
use App\Models\User;
use Illuminate\Support\Collection;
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
        'type_echantillon' => 'Ponctuelle',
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

    public function __construct(private readonly BetonCommentaireService $commentaires) {}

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
        if (($filters['statut'] ?? '') === 'emis') {
            $q->whereNotNull('emis_at');
        } elseif (($filters['statut'] ?? '') === 'a_emettre') {
            $q->whereNull('emis_at');
        }

        return $q->orderByDesc('updated_at')->limit(500)->get()->map(fn (BetonPvCommentaire $r) => $this->ligne($r));
    }

    /** @return array<string, mixed> */
    public function detail(BetonPvCommentaire $r): array
    {
        $pv = $r->pv()->with(['client', 'site:id,name', 'technicien:id,name', 'eprouvettes'])->firstOrFail();
        $serie = $pv->eprouvettes->where('age_valeur', $r->age_valeur)->where('age_unite', $r->age_unite)->values();
        $seuil = $this->commentaires->seuilClasse($pv->classe_beton);
        $norme = self::NORMES[$pv->type_essai] ?? self::NORMES[BetonPv::TYPE_COMPRESSION];

        return $this->ligne($r) + [
            'pv' => [
                'id' => $pv->id,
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
            'eprouvettes' => $serie->map(fn (BetonEprouvette $e) => [
                'numero' => $e->numero,
                'date_essai' => ($e->date_ecrasement ?? $e->date_essai)?->toDateString(),
                'masse' => $e->masse,
                'd1' => $e->d1, 'd2' => $e->d2, 'h1' => $e->h1,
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
    public function modifier(BetonPvCommentaire $r, array $data): BetonPvCommentaire
    {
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
    public function regenerer(BetonPvCommentaire $r): BetonPvCommentaire
    {
        $r->update(['texte_manuel' => false]);

        return $this->commentaires->generer($r->pv, $r->age_valeur, $r->age_unite) ?? $r;
    }

    public function emettre(BetonPvCommentaire $r, User $user, bool $emis = true): BetonPvCommentaire
    {
        if ($emis && ! $r->texte) {
            throw new InvalidArgumentException('Renseignez le commentaire avant d’émettre le rapport.');
        }
        $r->update($emis
            ? ['emis_at' => now(), 'emis_par' => $user->id, 'date_emission' => $r->date_emission ?? now()->toDateString()]
            : ['emis_at' => null, 'emis_par' => null]);

        return $r;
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
            'classe_beton' => $pv->classe_beton,
            'lieu' => trim(implode(' — ', array_filter([$pv->lieu, $pv->immeuble]))),
            'date_prelevement' => $pv->date_prelevement?->toDateString(),
            'resistance_moyenne' => $r->resistance_moyenne,
            'texte' => $r->texte,
            'texte_manuel' => $r->texte_manuel,
            'date_emission' => $r->date_emission?->toDateString(),
            'emis' => $r->emis_at !== null,
        ];
    }
}
