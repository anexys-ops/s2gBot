<?php

namespace App\Services;

use App\Models\BonCommande;
use App\Models\MissionTask;
use App\Models\OrdreMission;
use App\Models\Sample;
use Illuminate\Support\Collection;

/**
 * Suivi de réception d'un ordre de mission, regroupé par jalon du devis (même logique que
 * « Jalons réceptionnés ») : un jalon est réceptionné dès qu'un échantillon d'une de ses tâches
 * est arrivé au labo. OdM labo : FOLD rattachés aux tâches ; OdM terrain/ingénieur : FOLD produits
 * par les missions. Une ligne hors jalon forme son propre groupe.
 */
class OrdreMissionReceptionSummary
{
    public function __construct(
        private readonly DevisJalonResolver $jalonResolver,
    ) {}

    /** @param  Collection<int, OrdreMission>  $orders */
    public function attach(Collection $orders): void
    {
        if ($orders->isEmpty()) {
            return;
        }

        $sampleCols = 'id,fold_number,transco_number,status,task_id,received_at';
        $tasks = MissionTask::query()
            ->whereHas('ordreMissionLigne', fn ($q) => $q->whereIn('ordre_mission_id', $orders->pluck('id')))
            ->with([
                'ordreMissionLigne:id,ordre_mission_id,bon_commande_ligne_id,devis_jalon_id,libelle,ordre',
                'ordreMissionLigne.bonCommandeLigne:id,bon_commande_id,ref_article_id,libelle',
                'samples:'.$sampleCols,
                'samples.task:id,pv_numbers',
                'ownSamples:'.$sampleCols,
                'ownSamples.labTasks:id,lab_reference',
            ])
            ->get(['id', 'ordre_mission_ligne_id', 'statut', 'pv_numbers', 'lab_reference'])
            ->groupBy(fn (MissionTask $t) => $t->ordreMissionLigne?->ordre_mission_id);

        $bcs = BonCommande::query()
            ->with('quote:id,meta')
            ->whereIn('id', $orders->pluck('bon_commande_id')->filter()->unique())
            ->get(['id', 'quote_id'])
            ->keyBy('id');

        foreach ($orders as $order) {
            $bc = $bcs->get($order->bon_commande_id);
            $orderTasks = ($tasks->get($order->id) ?? collect())
                ->reject(fn (MissionTask $t) => $t->statut === MissionTask::STATUT_REJECTED)
                ->sortBy(fn (MissionTask $t) => [$t->ordreMissionLigne?->ordre ?? 0, $t->id]);

            $groups = [];
            $receivedTasks = 0;
            foreach ($orderTasks as $task) {
                [$key, $jalon, $libelle] = $this->groupFor($bc, $task);
                $groups[$key] ??= [
                    'key' => $key,
                    'jalon' => $jalon,
                    'libelle' => $libelle,
                    'taches' => 0,
                    'taches_receptionnees' => 0,
                    'recu' => false,
                    // Mission terrain terminée, étiquettes pas encore générées par la réception (remarque V6 n° 4).
                    'en_attente_reception' => false,
                    'folds' => [],
                    'numeros_transco' => [],
                    'pv_numbers' => [],
                    // Réf. labo par groupe d'articles (remarque V6 n° 2), affichée avec le Transco (V9 n° 1).
                    'lab_references' => [],
                    'derniere_reception_at' => null,
                ];
                $g = &$groups[$key];
                $g['taches']++;

                $samples = $order->type === OrdreMission::TYPE_LABO ? $task->samples : $task->ownSamples;
                $arrived = $samples->filter(fn (Sample $s) => in_array($s->status, LabJalonsRecusService::RECEIVED_STATUSES, true));
                if ($samples->contains(fn (Sample $s) => $s->status === Sample::STATUS_EN_TRANSIT)) {
                    $g['en_attente_reception'] = true;
                }
                if ($arrived->isNotEmpty()) {
                    $receivedTasks++;
                    $g['taches_receptionnees']++;
                    $g['recu'] = true;
                }
                foreach ($arrived as $sample) {
                    if ($sample->fold_number) {
                        $g['folds'][] = $sample->fold_number;
                    }
                    if ($sample->transco_number) {
                        $g['numeros_transco'][] = $sample->transco_number;
                    }
                    $at = $sample->received_at?->toIso8601String();
                    if ($at && ($g['derniere_reception_at'] === null || $at > $g['derniere_reception_at'])) {
                        $g['derniere_reception_at'] = $at;
                    }
                }
                foreach ($task->pv_numbers ?? [] as $pv) {
                    $g['pv_numbers'][] = (string) $pv;
                }
                if ($task->lab_reference) {
                    $g['lab_references'][] = (string) $task->lab_reference;
                }
                if ($order->type !== OrdreMission::TYPE_LABO) {
                    foreach ($samples as $sample) {
                        foreach ($sample->labTasks as $labTask) {
                            if ($labTask->lab_reference) {
                                $g['lab_references'][] = (string) $labTask->lab_reference;
                            }
                        }
                    }
                }
                foreach ($samples as $sample) {
                    foreach ($sample->task?->pv_numbers ?? [] as $pv) {
                        $g['pv_numbers'][] = (string) $pv;
                    }
                }
                unset($g);
            }

            $groups = array_values(array_map(function (array $g) {
                foreach (['folds', 'numeros_transco', 'pv_numbers', 'lab_references'] as $k) {
                    $g[$k] = array_values(array_unique($g[$k]));
                }
                $g['en_attente_reception'] = $g['en_attente_reception'] && ! $g['recu'];

                return $g;
            }, $groups));

            $received = array_values(array_filter($groups, fn (array $g) => $g['recu']));
            $order->setAttribute('reception', [
                'taches' => $orderTasks->count(),
                'taches_receptionnees' => $receivedTasks,
                'jalons' => count($groups),
                'jalons_receptionnes' => count($received),
                'jalons_en_attente_reception' => count(array_filter($groups, fn (array $g) => $g['en_attente_reception'])),
                'pv_numbers' => array_values(array_unique(array_merge([], ...array_column($groups, 'pv_numbers')))),
                'numeros_reception' => array_values(array_unique(array_merge([], ...array_column($received, 'numeros_transco')))),
                'lab_references' => array_values(array_unique(array_merge([], ...array_column($groups, 'lab_references')))),
                'groupes' => $groups,
            ]);
        }
    }

    /**
     * Jalon d'une tâche : jalon choisi à la création de la ligne d'OdM, sinon jalon du devis
     * contenant l'article de la ligne de BC, sinon la ligne elle-même.
     *
     * @return array{0: string, 1: array{id: string, code: string|null, label: string}|null, 2: string}
     */
    private function groupFor(?BonCommande $bc, MissionTask $task): array
    {
        $ligne = $task->ordreMissionLigne;
        $jalons = $bc?->quote?->meta['devis_jalons'] ?? [];

        $jalon = null;
        if ($ligne?->devis_jalon_id) {
            foreach ($jalons as $j) {
                if ((string) ($j['id'] ?? '') === (string) $ligne->devis_jalon_id) {
                    $jalon = [
                        'id' => (string) $j['id'],
                        'code' => $j['s2g_code'] ?? null,
                        'label' => trim((string) ($j['libelle'] ?? '')),
                    ];
                    break;
                }
            }
        }
        $jalon ??= $this->jalonResolver->jalonsForLigne($bc, $ligne?->bonCommandeLigne)[0] ?? null;

        if ($jalon !== null && $jalon['id'] !== '') {
            $libelle = trim(($jalon['code'] ? $jalon['code'].' — ' : '').$jalon['label']);

            return ['j:'.$jalon['id'], $jalon, $libelle !== '' ? $libelle : 'Jalon'];
        }

        $libelle = $ligne?->libelle ?: $ligne?->bonCommandeLigne?->libelle ?: 'Tâche';

        return ['l:'.($ligne?->id ?? $task->id), null, $libelle];
    }
}
