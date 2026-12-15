<?php

namespace App\Services;

use App\Models\MissionTask;
use App\Models\OrdreMission;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Chaîne d'une opération (remarques V9) : un même jalon d'un BC peut être planifié plusieurs fois,
 * chaque planification produisant son ordre de mission terrain et son ordre de mission labo.
 * La chaîne est identifiée par l'ordre de mission « porteur » :
 *  - tâche terrain / ingénieur : son propre ordre de mission ;
 *  - tâche labo : l'ordre de mission terrain du FOLD qu'elle traite (échantillon → mission terrain) ;
 *    à défaut, celui des autres tâches du même ordre de mission labo (même jalon d'abord) ;
 *    à défaut (jalon 100 % labo), son propre ordre de mission labo.
 *
 * Sert à compter l'avancement d'un jalon par ordre de mission (fenêtre Opérations) et à reporter
 * le n° de PV et la réf. labo sur la tâche « Rapport » de la même chaîne.
 */
class OperationChainService
{
    /** Une tâche « Rapport » : libellé de la ligne d'OM ou de l'article contenant « rapport ». */
    public static function isRapportTask(MissionTask $task): bool
    {
        $task->loadMissing('ordreMissionLigne.article');
        $labels = [$task->ordreMissionLigne?->libelle, $task->ordreMissionLigne?->article?->libelle];
        foreach ($labels as $label) {
            if (is_string($label) && preg_match('/rapport/i', $label)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Ordre de mission porteur de chaque tâche.
     *
     * @param  Collection<int, MissionTask>  $tasks  tâches avec ordreMissionLigne (ordre_mission_id, bon_commande_ligne_id)
     * @param  array<int, string>  $jalonKeyByTask  clé de jalon par tâche (pour le repli par jalon)
     * @return array<int, int> id tâche => id ordre de mission porteur
     */
    public function chainOmIds(Collection $tasks, array $jalonKeyByTask = []): array
    {
        if ($tasks->isEmpty()) {
            return [];
        }
        $omIds = $tasks->map(fn (MissionTask $t) => $t->ordreMissionLigne?->ordre_mission_id)->filter()->unique()->values();
        $oms = OrdreMission::query()->whereIn('id', $omIds)->get(['id', 'type', 'bon_commande_id'])->keyBy('id');
        $omTypes = $oms->map(fn (OrdreMission $om) => $om->type);

        $laboTaskIds = $tasks
            ->filter(fn (MissionTask $t) => ($omTypes[$t->ordreMissionLigne?->ordre_mission_id] ?? null) === OrdreMission::TYPE_LABO)
            ->pluck('id')->values();

        // Tâche labo → mission terrain d'origine de ses FOLD → ordre de mission terrain.
        $terrainOmByLabo = [];
        foreach ($laboTaskIds->chunk(500) as $chunk) {
            $rows = DB::table('mission_task_samples')
                ->join('samples', 'samples.id', '=', 'mission_task_samples.sample_id')
                ->join('mission_tasks as origin', 'origin.id', '=', 'samples.task_id')
                ->join('ordre_mission_lignes as oml', 'oml.id', '=', 'origin.ordre_mission_ligne_id')
                ->whereIn('mission_task_samples.mission_task_id', $chunk->all())
                ->whereNull('origin.deleted_at')
                ->select('mission_task_samples.mission_task_id as lab_task_id', 'oml.ordre_mission_id as om_id')
                ->orderBy('samples.id')
                ->get();
            foreach ($rows as $row) {
                $terrainOmByLabo[(int) $row->lab_task_id] ??= (int) $row->om_id;
            }
        }

        $out = [];
        $byOmJalon = [];
        $byOm = [];
        // Ordres de mission terrain par BC + jalon : repli quand le FOLD n'est pas encore relié.
        $terrainByBcJalon = [];
        $bcJalonKey = fn (MissionTask $t): string => ($oms[$t->ordreMissionLigne?->ordre_mission_id]?->bon_commande_id ?? 0).'|'.($jalonKeyByTask[$t->id] ?? '');
        foreach ($tasks as $task) {
            $omId = (int) ($task->ordreMissionLigne?->ordre_mission_id ?? 0);
            if (isset($terrainOmByLabo[$task->id])) {
                $chain = $terrainOmByLabo[$task->id];
                $out[$task->id] = $chain;
                $byOmJalon[$omId.'|'.($jalonKeyByTask[$task->id] ?? '')][] = $chain;
                $byOm[$omId][] = $chain;
            } elseif (! $laboTaskIds->contains($task->id)) {
                $out[$task->id] = $omId;
                $terrainByBcJalon[$bcJalonKey($task)][$omId] = true;
            }
        }

        $mostCommon = static function (array $values): int {
            $counts = array_count_values($values);
            arsort($counts);

            return (int) array_key_first($counts);
        };
        foreach ($tasks as $task) {
            if (isset($out[$task->id])) {
                continue;
            }
            $omId = (int) ($task->ordreMissionLigne?->ordre_mission_id ?? 0);
            $sameJalon = $byOmJalon[$omId.'|'.($jalonKeyByTask[$task->id] ?? '')] ?? [];
            $terrainOms = array_keys($terrainByBcJalon[$bcJalonKey($task)] ?? []);
            $out[$task->id] = match (true) {
                $sameJalon !== [] => $mostCommon($sameJalon),
                // Une seule mission terrain sur ce jalon : la tâche labo en fait partie (FOLD pas encore reçu).
                count($terrainOms) === 1 => (int) $terrainOms[0],
                ($byOm[$omId] ?? []) !== [] => $mostCommon($byOm[$omId]),
                default => $omId,
            };
        }

        return $out;
    }
}
