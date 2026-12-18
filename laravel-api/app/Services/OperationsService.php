<?php

namespace App\Services;

use App\Models\BonCommande;
use App\Models\BonCommandeLigne;
use App\Models\BonLivraisonLigne;
use App\Models\Catalogue\Article;
use App\Models\MissionTask;
use App\Models\RapportBC;
use App\Models\RapportBCVersion;
use Illuminate\Support\Collection;

/**
 * Fenêtre « Opérations » (remarques V8) : un jalon planifié = un jalon du devis d'un BC
 * (ou une ligne de BC hors jalon), avec ses tâches, son rapport de mission et son BLC.
 *
 * - executes : toutes les tâches du jalon sont validées et il n'est pas encore dans un BLC ;
 * - en_cours : au moins une tâche n'est pas validée ;
 * - clotures : le jalon figure dans un BLC (rapport livré au client).
 */
class OperationsService
{
    public const ETAT_EXECUTE = 'execute';

    public const ETAT_EN_COURS = 'en_cours';

    public const ETAT_CLOTURE = 'cloture';

    /** Statuts de tâche ignorés pour l'avancement (annulées). */
    private const IGNORED_TASK_STATUTS = [MissionTask::STATUT_REJECTED];

    public function __construct(
        private readonly DevisJalonResolver $jalonResolver,
        private readonly OperationChainService $chains,
    ) {}

    /**
     * Jalon d'une ligne de BC : clé stable, libellé, code, groupe d'articles, quantité.
     *
     * @return array{key: string, label: string, code: ?string, ref_article_id: ?int, groupe_code: ?string, quantite: float, unite: ?string, montant_ht: ?float}
     */
    public function jalonForLigne(BonCommande $bc, BonCommandeLigne $ligne): array
    {
        $bc->loadMissing('quote:id,meta');
        $match = $this->jalonResolver->jalonsForLigne($bc, $ligne)[0] ?? null;
        if ($match !== null && $match['id'] !== '') {
            $meta = collect($bc->quote?->meta['devis_jalons'] ?? [])->firstWhere('id', $match['id']) ?? [];
            $refArticleId = isset($meta['ref_article_id']) ? (int) $meta['ref_article_id'] : null;

            return [
                'key' => 'j:'.$match['id'],
                'label' => $match['label'] !== '' ? $match['label'] : (string) $ligne->libelle,
                'code' => $match['code'] ?? null,
                'ref_article_id' => $refArticleId ?: null,
                'groupe_code' => $refArticleId ? Article::query()->whereKey($refArticleId)->value('groupe_code') : null,
                'quantite' => (float) ($meta['quantity'] ?? 1),
                'unite' => $meta['unite'] ?? null,
                'montant_ht' => isset($meta['montant_ht']) ? (float) $meta['montant_ht'] : null,
            ];
        }

        $article = $ligne->ref_article_id ? Article::query()->find($ligne->ref_article_id, ['id', 'code', 'groupe_code', 'unite']) : null;

        return [
            'key' => 'l:'.$ligne->id,
            'label' => (string) $ligne->libelle,
            'code' => $article?->code,
            'ref_article_id' => null,
            'groupe_code' => $article?->groupe_code,
            'quantite' => (float) $ligne->quantite,
            'unite' => $article?->unite,
            'montant_ht' => $ligne->montant_ht !== null ? (float) $ligne->montant_ht : null,
        ];
    }

    /**
     * @param  array{client_id?: ?int, date_from?: ?string, date_to?: ?string, search?: ?string}  $filters
     * @return Collection<int, array<string, mixed>>
     */
    public function list(array $filters = []): Collection
    {
        $tasks = MissionTask::query()
            ->select('mission_tasks.*')
            ->join('ordre_mission_lignes', 'ordre_mission_lignes.id', '=', 'mission_tasks.ordre_mission_ligne_id')
            ->join('bons_commande_lignes', 'bons_commande_lignes.id', '=', 'ordre_mission_lignes.bon_commande_ligne_id')
            ->join('bons_commande', 'bons_commande.id', '=', 'bons_commande_lignes.bon_commande_id')
            ->join('ordres_mission', 'ordres_mission.id', '=', 'ordre_mission_lignes.ordre_mission_id')
            ->whereNull('bons_commande.deleted_at')
            ->whereNull('ordres_mission.deleted_at')
            // BC ou OM annulé : plus d'opération à suivre ni à livrer.
            ->where('bons_commande.statut', '!=', BonCommande::STATUT_ANNULE)
            ->where('ordres_mission.statut', '!=', \App\Models\OrdreMission::STATUT_ANNULE)
            ->when($filters['client_id'] ?? null, fn ($q, $clientId) => $q->where('bons_commande.client_id', $clientId))
            ->with([
                'ordreMissionLigne:id,ordre_mission_id,bon_commande_ligne_id,libelle',
                'ordreMissionLigne.bonCommandeLigne:id,bon_commande_id,ref_article_id,libelle,quantite,montant_ht',
            ])
            ->get();

        $bcIds = $tasks->map(fn (MissionTask $t) => $t->ordreMissionLigne?->bonCommandeLigne?->bon_commande_id)->filter()->unique()->values();
        $bcs = BonCommande::query()
            ->whereIn('id', $bcIds)
            ->with(['quote:id,meta', 'client:id,name', 'dossier:id,reference,titre,site_id', 'dossier.site:id,name', 'centreGroup:id,code'])
            ->get()
            ->keyBy('id');

        // Jalon de chaque tâche, puis ordre de mission porteur (une planification = une opération).
        $jalonCache = [];
        $jalonByTask = [];
        $jalonKeyByTask = [];
        foreach ($tasks as $task) {
            $ligne = $task->ordreMissionLigne?->bonCommandeLigne;
            $bc = $ligne ? $bcs->get($ligne->bon_commande_id) : null;
            if (! $ligne || ! $bc) {
                continue;
            }
            $jalonByTask[$task->id] = $jalonCache[$ligne->id] ??= $this->jalonForLigne($bc, $ligne);
            $jalonKeyByTask[$task->id] = $jalonByTask[$task->id]['key'];
        }
        $chainByTask = $this->chains->chainOmIds($tasks->filter(fn (MissionTask $t) => isset($jalonByTask[$t->id]))->values(), $jalonKeyByTask);
        $omNumeros = \App\Models\OrdreMission::withTrashed()
            ->whereIn('id', collect($chainByTask)->values()->merge($tasks->map(fn (MissionTask $t) => $t->ordreMissionLigne?->ordre_mission_id))->filter()->unique())
            ->pluck('numero', 'id');

        $groups = [];
        foreach ($tasks as $task) {
            if (! isset($jalonByTask[$task->id])) {
                continue;
            }
            $ligne = $task->ordreMissionLigne->bonCommandeLigne;
            $bc = $bcs->get($ligne->bon_commande_id);
            $jalon = $jalonByTask[$task->id];
            $chainOmId = $chainByTask[$task->id] ?? (int) $task->ordreMissionLigne->ordre_mission_id;
            $gk = $bc->id.'|'.$jalon['key'].'|'.$chainOmId;

            if (! isset($groups[$gk])) {
                $groups[$gk] = [
                    'key' => $gk,
                    'jalon_key' => $jalon['key'],
                    'chain_ordre_mission_id' => $chainOmId,
                    'ordres_mission' => [],
                    'jalon' => [
                        'label' => $jalon['label'],
                        'code' => $jalon['code'],
                        'groupe_code' => $jalon['groupe_code'],
                    ],
                    'quantite' => $jalon['quantite'],
                    'unite' => $jalon['unite'],
                    'montant_ht' => $jalon['montant_ht'],
                    'bon_commande' => ['id' => $bc->id, 'numero' => $bc->numero, 'date_commande' => $bc->date_commande?->format('Y-m-d')],
                    'client' => $bc->client ? ['id' => $bc->client->id, 'name' => $bc->client->name] : null,
                    'chantier' => $bc->dossier?->site ? ['id' => $bc->dossier->site->id, 'name' => $bc->dossier->site->name] : null,
                    'centre_code' => $bc->centreGroup?->code,
                    'pv_numbers' => [],
                    'lab_references' => [],
                    'task_ids' => [],
                    'taches_total' => 0,
                    'taches_validees' => 0,
                    'date' => null,
                ];
            }
            $omId = (int) $task->ordreMissionLigne->ordre_mission_id;
            $groups[$gk]['ordres_mission'][$omId] = $omNumeros[$omId] ?? null;
            $groups[$gk]['task_ids'][] = $task->id;

            $g = &$groups[$gk];
            if (! in_array($task->statut, self::IGNORED_TASK_STATUTS, true)) {
                $g['taches_total']++;
                if ($task->statut === MissionTask::STATUT_VALIDATED) {
                    $g['taches_validees']++;
                }
            }
            foreach ($task->pv_numbers ?? [] as $pv) {
                $g['pv_numbers'][] = (string) $pv;
            }
            if ($task->lab_reference) {
                $g['lab_references'][] = (string) $task->lab_reference;
            }
            $d = $task->planned_date?->format('Y-m-d') ?? $task->due_date?->format('Y-m-d');
            if ($d !== null && ($g['date'] === null || $d < $g['date'])) {
                $g['date'] = $d;
            }
            unset($g);
        }

        if ($groups === []) {
            return collect();
        }

        // Nombre d'opérations du jalon (un même jalon peut être planifié plusieurs fois).
        $opsPerJalon = array_count_values(array_map(fn (array $g) => $g['bon_commande']['id'].'|'.$g['jalon_key'], $groups));
        foreach ($groups as &$g) {
            $g['operations_jalon'] = $opsPerJalon[$g['bon_commande']['id'].'|'.$g['jalon_key']] ?? 1;
        }
        unset($g);

        // Rapports de mission : rattachés à l'opération de leur tâche Rapport (ou de leur ordre de mission).
        $groupByTask = [];
        $groupsByBcJalon = [];
        $groupByOm = [];
        foreach ($groups as $gk => $g) {
            foreach ($g['task_ids'] as $tid) {
                $groupByTask[$tid] = $gk;
            }
            $groupsByBcJalon[$g['bon_commande']['id'].'|'.$g['jalon_key']][] = $gk;
            foreach (array_keys($g['ordres_mission']) as $omId) {
                $groupByOm[$g['bon_commande']['id'].'|'.$g['jalon_key'].'|'.$omId] = $gk;
            }
        }
        $claimed = [];
        $groupForRapport = function (RapportBC $r) use ($groupByTask, $groupsByBcJalon, $groupByOm, &$claimed): ?string {
            if ($r->mission_task_id && isset($groupByTask[$r->mission_task_id])) {
                return $groupByTask[$r->mission_task_id];
            }
            if ($r->ordre_mission_id && isset($groupByOm[$r->bon_commande_id.'|'.$r->jalon_key.'|'.$r->ordre_mission_id])) {
                return $groupByOm[$r->bon_commande_id.'|'.$r->jalon_key.'|'.$r->ordre_mission_id];
            }
            // Rapport lié à une tâche ou à un ordre de mission absents de ces opérations (OM supprimé,
            // autre planification) : jamais recollé ailleurs (ex. RAP-2026-0007 de l'OM-T-2026-0113 supprimé).
            if ($r->mission_task_id || $r->ordre_mission_id) {
                return null;
            }
            $candidates = $groupsByBcJalon[$r->bon_commande_id.'|'.$r->jalon_key] ?? [];

            if (count($candidates) === 1) {
                return $candidates[0];
            }
            // Rapport ancien sans tâche ni OM : rattaché à la première opération du jalon qui n'a pas encore de rapport.
            foreach ($candidates as $candidate) {
                if (! isset($claimed[$candidate])) {
                    return $candidate;
                }
            }

            return null;
        };

        $rapports = RapportBC::query()
            ->whereIn('bon_commande_id', $bcIds)
            ->whereNotNull('jalon_key')
            ->with(['versions' => fn ($q) => $q->orderByDesc('version_number')])
            ->orderByRaw('reference_rapport is null')
            ->orderByDesc('id')
            ->get();
        $rapportByGroup = [];
        $groupByRapportId = [];
        foreach ($rapports as $r) {
            $gk = $groupForRapport($r);
            if ($gk === null) {
                continue;
            }
            $rapportByGroup[$gk] ??= $r;
            $claimed[$gk] = true;
            $groupByRapportId[$r->id] = $gk;
        }
        $rapports = collect($rapportByGroup);

        // Jalons déjà livrés (BLC) : par le rapport livré, sinon par le jalon s'il n'a qu'une opération.
        $blLines = [];
        $lines = BonLivraisonLigne::query()
            ->whereNotNull('jalon_key')
            ->whereHas('bonLivraison')
            // Attachement multi-devis : chaque ligne porte son propre bon de commande.
            ->where(fn ($q) => $q->whereIn('bon_commande_id', $bcIds)
                ->orWhere(fn ($q2) => $q2->whereNull('bon_commande_id')
                    ->whereHas('bonLivraison', fn ($bq) => $bq->whereIn('bon_commande_id', $bcIds))))
            ->with('bonLivraison:id,numero,bon_commande_id,statut,date_livraison')
            ->get();
        // Déjà livré par jalon : une opération suivante ne facture que le reste (pas de double facturation).
        $deliveredByJalon = [];
        foreach ($lines as $line) {
            $jk = ($line->bon_commande_id ?? $line->bonLivraison?->bon_commande_id).'|'.$line->jalon_key;
            $deliveredByJalon[$jk]['quantite'] = ($deliveredByJalon[$jk]['quantite'] ?? 0) + (float) $line->quantite_livree;
            $deliveredByJalon[$jk]['montant_ht'] = ($deliveredByJalon[$jk]['montant_ht'] ?? 0) + (float) $line->montant_ht;
        }
        foreach ($lines as $line) {
            $gk = $line->rapport_bc_id ? ($groupByRapportId[$line->rapport_bc_id] ?? null) : null;
            // BLC antérieur aux opérations par OM (sans rapport) : il couvrait tout le jalon.
            $targets = $gk !== null ? [$gk] : ($groupsByBcJalon[($line->bon_commande_id ?? $line->bonLivraison?->bon_commande_id).'|'.$line->jalon_key] ?? []);
            foreach ($targets as $target) {
                $blLines[$target] ??= $line;
            }
        }
        $blLines = collect($blLines);

        $search = trim((string) ($filters['search'] ?? ''));

        return collect($groups)
            ->map(function (array $g) use ($rapports, $blLines, $deliveredByJalon) {
                $rapport = $rapports->get($g['key']);
                $bl = $blLines->get($g['key'])?->bonLivraison;
                $delivered = $deliveredByJalon[$g['bon_commande']['id'].'|'.$g['jalon_key']] ?? null;
                if (! $bl && $delivered !== null) {
                    $g['quantite'] = $g['quantite'] !== null ? max(0, round((float) $g['quantite'] - $delivered['quantite'], 3)) : null;
                    $g['montant_ht'] = $g['montant_ht'] !== null ? max(0, round((float) $g['montant_ht'] - $delivered['montant_ht'], 2)) : null;
                }
                $g['pv_numbers'] = array_values(array_unique($g['pv_numbers']));
                $g['lab_references'] = array_values(array_unique($g['lab_references']));
                $g['date'] ??= $g['bon_commande']['date_commande'];
                $g['ordres_mission'] = collect($g['ordres_mission'])
                    ->map(fn ($numero, $id) => ['id' => (int) $id, 'numero' => $numero])
                    ->values()->all();
                unset($g['task_ids']);

                $final = $rapport?->versions->firstWhere('kind', RapportBCVersion::KIND_FINAL);
                $downloadable = $final ?? $rapport?->versions->first(fn (RapportBCVersion $v) => (bool) $v->file_path);

                $g['rapport'] = $rapport ? [
                    'id' => $rapport->id,
                    'numero' => $rapport->numero,
                    'statut' => $rapport->statut,
                    'reference_rapport' => $rapport->reference_rapport,
                    'numero_pv' => $rapport->numero_pv,
                    'reference_labo' => $rapport->reference_labo,
                    'page_garde_type' => $rapport->page_garde_type,
                    'download_version_id' => $downloadable?->id,
                    'has_final' => (bool) $final,
                ] : null;
                $g['numero_pv'] = $rapport?->numero_pv ?: (implode(', ', $g['pv_numbers']) ?: null);
                $g['reference_labo'] = $rapport?->reference_labo ?: (implode(', ', $g['lab_references']) ?: null);
                $g['reference_rapport'] = $rapport?->reference_rapport;
                $g['bon_livraison'] = $bl ? ['id' => $bl->id, 'numero' => $bl->numero, 'statut' => $bl->statut] : null;

                $allValidated = $g['taches_total'] > 0 && $g['taches_validees'] === $g['taches_total'];
                $g['etat'] = $bl ? self::ETAT_CLOTURE : ($allValidated ? self::ETAT_EXECUTE : self::ETAT_EN_COURS);
                $g['blc_ready'] = $g['etat'] === self::ETAT_EXECUTE
                    && in_array($rapport?->statut, [RapportBC::STATUT_VALIDE, RapportBC::STATUT_ARCHIVE], true)
                    && $rapport?->reference_rapport
                    && $downloadable !== null;
                $g['blc_blockers'] = $this->blockers($g, $rapport, $downloadable);
                unset($g['lab_references']);

                return $g;
            })
            ->filter(fn (array $g) => $this->inPeriod($g['date'], $filters['date_from'] ?? null, $filters['date_to'] ?? null))
            ->filter(fn (array $g) => $search === '' || $this->matches($g, $search))
            ->sortByDesc('date')
            ->values();
    }

    /** @return list<string> */
    private function blockers(array $g, ?RapportBC $rapport, ?RapportBCVersion $downloadable): array
    {
        $out = [];
        if ($g['taches_total'] === 0 || $g['taches_validees'] < $g['taches_total']) {
            $out[] = 'tâches non toutes validées';
        }
        if (! $rapport?->reference_rapport) {
            $out[] = 'référence rapport non générée';
        } elseif (! in_array($rapport->statut, [RapportBC::STATUT_VALIDE, RapportBC::STATUT_ARCHIVE], true)) {
            $out[] = 'rapport non validé';
        }
        if ($downloadable === null) {
            $out[] = 'rapport non joint';
        }

        return $out;
    }

    private function inPeriod(?string $date, ?string $from, ?string $to): bool
    {
        if (! $from && ! $to) {
            return true;
        }
        if ($date === null) {
            return false;
        }

        return (! $from || $date >= $from) && (! $to || $date <= $to);
    }

    private function matches(array $g, string $search): bool
    {
        $haystack = implode(' ', array_filter([
            $g['client']['name'] ?? null,
            $g['chantier']['name'] ?? null,
            $g['bon_commande']['numero'] ?? null,
            $g['jalon']['label'] ?? null,
            $g['jalon']['code'] ?? null,
            $g['numero_pv'] ?? null,
            $g['reference_labo'] ?? null,
            $g['reference_rapport'] ?? null,
            $g['bon_livraison']['numero'] ?? null,
        ]));

        return mb_stripos($haystack, $search) !== false;
    }
}
