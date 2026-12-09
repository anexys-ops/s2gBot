<?php

namespace App\Console\Commands;

use App\Models\MissionTask;
use App\Models\OrdreMission;
use App\Models\Sample;
use App\Services\LabReferenceService;
use Illuminate\Console\Command;

/** Attribue la Réf. labo aux tâches labo déjà réceptionnées (rattrapage après mise en place V6). */
class AssignLabReferences extends Command
{
    protected $signature = 'lab:assign-references {--dry-run}';

    protected $description = 'Attribue la Réf. labo (groupe/année) aux tâches labo réceptionnées qui n\'en ont pas';

    public function handle(LabReferenceService $service): int
    {
        $tasks = MissionTask::query()
            ->whereNull('lab_reference')
            ->whereNotIn('statut', [MissionTask::STATUT_REJECTED])
            ->whereHas('ordreMissionLigne.ordreMission', fn ($q) => $q->where('type', OrdreMission::TYPE_LABO))
            ->whereHas('samples', fn ($q) => $q->whereNotNull('samples.received_at')
                ->whereNotIn('samples.status', [Sample::STATUS_EN_TRANSIT, Sample::STATUS_ANNULE, Sample::STATUS_REJETE]))
            ->orderBy('id')
            ->get();

        $done = 0;
        foreach ($tasks as $task) {
            if ($this->option('dry-run')) {
                $this->line("#{$task->id} {$task->unique_number}");
                continue;
            }
            if ($ref = $service->assign($task)) {
                $this->line("{$task->unique_number} → {$ref}");
                $done++;
            }
        }
        $this->info(($this->option('dry-run') ? $tasks->count().' tâche(s) éligible(s)' : "{$done} Réf. labo attribuée(s)"));

        return self::SUCCESS;
    }
}
