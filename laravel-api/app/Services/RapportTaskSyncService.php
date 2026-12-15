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
                $this->apply($rapportTask, $others, true);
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
    /**
     * @param  bool  $exact  true après un changement sur une tâche de l'opération : la tâche Rapport
     *                       reprend exactement l'état courant (un PV supprimé disparaît aussi).
     */
    private function apply(MissionTask $rapportTask, Collection $others, bool $exact = false): void
    {
        $oldPvText = implode(', ', $rapportTask->pv_numbers ?? []) ?: null;
        $oldLabRef = $rapportTask->lab_reference;
        $pvs = $others->flatMap(fn (MissionTask $t) => $t->pv_numbers ?? [])
            ->map(fn ($pv) => trim((string) $pv))->filter()->unique()->values()->all();
        $refs = $others->pluck('lab_reference')->map(fn ($r) => trim((string) $r))->filter()->unique()->values()->all();
        $labRef = $refs !== [] ? mb_substr(implode(', ', $refs), 0, 191) : null;

        $updates = [];
        if (($pvs !== [] || $exact) && $pvs !== array_values($rapportTask->pv_numbers ?? [])) {
            $updates['pv_numbers'] = $pvs;
        }
        if (($labRef !== null || $exact) && $labRef !== $rapportTask->lab_reference) {
            $updates['lab_reference'] = $labRef;
        }
        if ($updates !== []) {
            $rapportTask->forceFill($updates)->saveQuietly();
        }

        // Rapport de mission de la tâche : compléter le PV / la réf. labo restés vides.
        $pvText = implode(', ', $rapportTask->pv_numbers ?? []) ?: null;
        // Rapport validé ou archivé : son PDF est déjà généré, la signalétique n'est plus réécrite.
        RapportBC::query()->where('mission_task_id', $rapportTask->id)
            ->whereNotIn('statut', [RapportBC::STATUT_VALIDE, RapportBC::STATUT_ARCHIVE])
            ->get()
            ->each(function (RapportBC $rapport) use ($pvText, $rapportTask, $oldPvText, $oldLabRef) {
                // Vide, ou encore égal à la valeur reprise automatiquement : suit la tâche.
                // Une valeur saisie à la main dans le rapport n'est jamais écrasée.
                $fill = [];
                if (! $rapport->numero_pv || ($oldPvText !== null && $rapport->numero_pv === $oldPvText)) {
                    $fill['numero_pv'] = $pvText;
                }
                if (! $rapport->reference_labo || ($oldLabRef !== null && $rapport->reference_labo === $oldLabRef)) {
                    $fill['reference_labo'] = $rapportTask->lab_reference;
                }
                $fill = array_filter($fill, fn ($v, $k) => $v !== $rapport->{$k}, ARRAY_FILTER_USE_BOTH);
                if ($fill !== []) {
                    $rapport->forceFill($fill)->saveQuietly();
                }
            });
    }
}
