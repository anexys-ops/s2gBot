<?php

namespace App\Services;

use App\Models\BonCommande;
use App\Models\MissionTask;
use App\Models\RapportBC;
use Illuminate\Support\Collection;

/**
 * Remarque V9 n° 1 : la tâche « Rapport » reprend automatiquement le n° de PV (saisi par le
 * technicien sur sa mission terrain) et la réf. labo (attribuée aux tâches labo à la réception)
 * des tâches de la même opération : même BC, même jalon, même chaîne d'ordres de mission.
 * Le rapport de mission rattaché à la tâche est complété de la même façon s'il est encore vide.
 */
class RapportTaskSyncService
{
    public function __construct(
        private readonly OperationsService $operations,
        private readonly OperationChainService $chains,
    ) {}

    /** Après modification du PV / de la réf. labo d'une tâche : met à jour les tâches Rapport liées. */
    public function afterTaskChanged(MissionTask $task): void
    {
        foreach ($this->operationTasks($task) as [$rapportTasks, $others]) {
            foreach ($rapportTasks as $rapportTask) {
                $this->apply($rapportTask, $others);
            }
        }
    }

    /** Recalcule le PV et la réf. labo d'une tâche Rapport (no-op si ce n'en est pas une). */
    public function syncRapportTask(MissionTask $task): MissionTask
    {
        if (! OperationChainService::isRapportTask($task)) {
            return $task;
        }
        foreach ($this->operationTasks($task) as [$rapportTasks, $others]) {
            foreach ($rapportTasks as $rapportTask) {
                if ($rapportTask->id === $task->id) {
                    $this->apply($rapportTask, $others);
                    $task->setRawAttributes($rapportTask->getAttributes(), true);
                }
            }
        }

        return $task;
    }

    /** Remplit les tâches Rapport existantes (rattrapage après mise à jour). @return int tâches modifiées */
    public function syncAll(): int
    {
        $changed = 0;
        MissionTask::query()
            ->whereHas('ordreMissionLigne', fn ($q) => $q->where(fn ($w) => $w
                ->where('libelle', 'like', '%rapport%')
                ->orWhereHas('article', fn ($a) => $a->where('libelle', 'like', '%rapport%'))))
            ->orderBy('id')
            ->each(function (MissionTask $task) use (&$changed) {
                $before = [$task->pv_numbers, $task->lab_reference];
                $this->syncRapportTask($task);
                if ($before !== [$task->pv_numbers, $task->lab_reference]) {
                    $changed++;
                }
            });

        return $changed;
    }

    /**
     * Opérations (chaînes) du jalon de la tâche : [tâches Rapport, autres tâches] par chaîne.
     *
     * @return list<array{0: Collection<int, MissionTask>, 1: Collection<int, MissionTask>}>
     */
    private function operationTasks(MissionTask $task): array
    {
        $task->loadMissing('ordreMissionLigne.bonCommandeLigne');
        $ligne = $task->ordreMissionLigne?->bonCommandeLigne;
        $bc = $ligne ? BonCommande::query()->with('quote:id,meta')->find($ligne->bon_commande_id) : null;
        if (! $ligne || ! $bc) {
            return [];
        }
        $jalonKey = $this->operations->jalonForLigne($bc, $ligne)['key'];

        $tasks = MissionTask::query()
            ->where('statut', '!=', MissionTask::STATUT_REJECTED)
            ->whereHas('ordreMissionLigne', fn ($q) => $q
                ->whereHas('bonCommandeLigne', fn ($b) => $b->where('bon_commande_id', $bc->id))
                ->whereHas('ordreMission'))
            ->with(['ordreMissionLigne.bonCommandeLigne', 'ordreMissionLigne.article'])
            ->get();
        $jalonCache = [];
        $jalonKeys = [];
        foreach ($tasks as $t) {
            $l = $t->ordreMissionLigne?->bonCommandeLigne;
            if ($l) {
                $jalonKeys[$t->id] = $jalonCache[$l->id] ??= $this->operations->jalonForLigne($bc, $l)['key'];
            }
        }
        $tasks = $tasks->filter(fn (MissionTask $t) => ($jalonKeys[$t->id] ?? null) === $jalonKey)->values();
        $chains = $this->chains->chainOmIds($tasks, $jalonKeys);

        return $tasks
            ->groupBy(fn (MissionTask $t) => $chains[$t->id] ?? 0)
            ->map(fn (Collection $c) => [
                $c->filter(fn (MissionTask $t) => OperationChainService::isRapportTask($t))->values(),
                $c->reject(fn (MissionTask $t) => OperationChainService::isRapportTask($t))->values(),
            ])
            ->filter(fn (array $pair) => $pair[0]->isNotEmpty())
            ->values()
            ->all();
    }

    /** @param  Collection<int, MissionTask>  $others */
    private function apply(MissionTask $rapportTask, Collection $others): void
    {
        $pvs = $others->flatMap(fn (MissionTask $t) => $t->pv_numbers ?? [])
            ->map(fn ($pv) => trim((string) $pv))->filter()->unique()->values()->all();
        $refs = $others->pluck('lab_reference')->map(fn ($r) => trim((string) $r))->filter()->unique()->values()->all();
        $labRef = $refs !== [] ? mb_substr(implode(', ', $refs), 0, 40) : null;

        $updates = [];
        if ($pvs !== [] && $pvs !== array_values($rapportTask->pv_numbers ?? [])) {
            $updates['pv_numbers'] = $pvs;
        }
        if ($labRef !== null && $labRef !== $rapportTask->lab_reference) {
            $updates['lab_reference'] = $labRef;
        }
        if ($updates !== []) {
            $rapportTask->forceFill($updates)->saveQuietly();
        }

        // Rapport de mission de la tâche : compléter le PV / la réf. labo restés vides.
        $pvText = implode(', ', $rapportTask->pv_numbers ?? []) ?: null;
        RapportBC::query()->where('mission_task_id', $rapportTask->id)->get()
            ->each(function (RapportBC $rapport) use ($pvText, $rapportTask) {
                $fill = array_filter([
                    'numero_pv' => ! $rapport->numero_pv ? $pvText : null,
                    'reference_labo' => ! $rapport->reference_labo ? $rapportTask->lab_reference : null,
                ]);
                if ($fill !== []) {
                    $rapport->forceFill($fill)->saveQuietly();
                }
            });
    }
}
