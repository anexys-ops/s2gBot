<?php

namespace App\Services;

use App\Models\BonCommande;
use App\Models\MissionTask;
use App\Models\OrdreMission;
use App\Models\PlanningEquipment;
use App\Models\PlanningHuman;

/**
 * Annulation en cascade : BC annulé → ses ordres de mission annulés → lignes et tâches
 * non validées annulées (le travail déjà validé est conservé), planning libéré.
 */
class DocumentCancellationService
{
    public static function cancelBonCommande(BonCommande $bc): void
    {
        OrdreMission::query()
            ->where('bon_commande_id', $bc->id)
            ->where('statut', '!=', OrdreMission::STATUT_ANNULE)
            ->get()
            ->each(function (OrdreMission $om) {
                $om->update(['statut' => OrdreMission::STATUT_ANNULE]);
                self::cancelOrdreMission($om);
            });
    }

    public static function cancelOrdreMission(OrdreMission $om): void
    {
        foreach ($om->lignes()->get() as $ligne) {
            $tasks = $ligne->missionTasks()->get();
            if ($tasks->contains(fn (MissionTask $t) => $t->statut === MissionTask::STATUT_VALIDATED)) {
                continue;
            }
            $ligne->update(['statut' => 'annule']);
            foreach ($tasks as $task) {
                if ($task->statut !== MissionTask::STATUT_REJECTED) {
                    $task->update(['statut' => MissionTask::STATUT_REJECTED]);
                }
                PlanningHuman::query()->where('mission_task_id', $task->id)->delete();
                PlanningEquipment::query()->where('mission_task_id', $task->id)->delete();
            }
        }
    }
}
