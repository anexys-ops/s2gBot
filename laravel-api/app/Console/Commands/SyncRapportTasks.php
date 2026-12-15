<?php

namespace App\Console\Commands;

use App\Services\RapportTaskSyncService;
use Illuminate\Console\Command;

/** Rattrapage V9 : reporte le n° de PV et la réf. labo sur les tâches « Rapport » existantes. */
class SyncRapportTasks extends Command
{
    protected $signature = 'rapport-tasks:sync';

    protected $description = 'Reporte le n° de PV et la réf. labo de chaque opération sur sa tâche Rapport';

    public function handle(RapportTaskSyncService $sync): int
    {
        $this->info($sync->syncAll().' tâche(s) Rapport mise(s) à jour.');

        return self::SUCCESS;
    }
}
