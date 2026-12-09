<?php

namespace App\Services;

use App\Models\BonCommandeLigne;
use App\Models\MissionTask;
use App\Models\OrderItem;
use App\Models\OrdreMission;
use App\Models\Sample;
use App\Models\Sequence;
use App\Models\TaskTestForm;
use App\Support\FormSampleCount;
use Illuminate\Support\Facades\Schema;

/**
 * Création des échantillons « en transit » (une étiquette par échantillon) à la clôture d'une
 * tâche de prélèvement terrain, depuis le back-office comme depuis l'application mobile.
 * Chaque échantillon porte la nature saisie par le technicien et est rattaché aux tâches labo du jalon.
 */
class TerrainSampleFactory
{
    public function __construct(private readonly LabTaskSampleLinker $labLinker) {}

    /**
     * Natures prévues pour la tâche, une entrée par étiquette (nature éventuellement vide) :
     * saisie explicite du technicien, sinon « Nombre d'échantillons » / « Nature d'échantillons »
     * du formulaire d'essai. Liste vide si rien n'est renseigné.
     *
     * @return list<string>
     */
    public function plannedNatures(MissionTask $task): array
    {
        $explicit = array_values(array_map(fn ($n) => trim((string) $n), $task->sample_natures ?? []));
        if ($explicit !== []) {
            return $explicit;
        }

        $forms = TaskTestForm::query()->where('mission_task_id', $task->id)->orderBy('id')->get(['id', 'answers']);
        foreach ($forms as $form) {
            $natures = FormSampleCount::naturesFromAnswers($form->answers);
            $count = FormSampleCount::fromAnswers($form->answers) ?? count($natures);
            if ($count < 1) {
                continue;
            }

            return array_pad(array_slice($natures, 0, $count), $count, '');
        }

        return [];
    }

    /**
     * @param  list<string>  $natures  une entrée par échantillon
     * @return int nombre d'échantillons créés
     */
    public function create(MissionTask $task, OrdreMission $ordreMission, BonCommandeLigne $source, array $natures, string $unit, string $note = ''): int
    {
        $total = count($natures);
        $pv = implode(', ', $task->pv_numbers ?? []);
        $created = 0;
        foreach (array_values($natures) as $i => $nature) {
            $sampleData = [
                'reference' => Sequence::next('ECH'),
                'reception_index' => $i + 1,
                'reception_batch_total' => $total,
                'dossier_id' => $ordreMission->dossier_id,
                'mission_order_id' => $ordreMission->id,
                'task_id' => $task->id,
                'prepared_by_task_at' => now(),
                'product_id' => $source->ref_article_id,
                'bon_commande_ligne_id' => $source->id,
                'description' => $source->libelle,
                'nature_echantillon' => trim((string) $nature) !== '' ? mb_substr(trim((string) $nature), 0, 191) : null,
                'sample_type' => 'autre',
                'collected_by' => $task->assigned_user_id,
                'collected_at' => now(),
                'status' => Sample::STATUS_EN_TRANSIT,
                'quantity' => 1,
                'notes' => trim("PV : {$pv} · Unité : {$unit}".($note !== '' ? " · {$note}" : '')),
            ];
            if (Schema::getConnection()->getDriverName() === 'sqlite') {
                $sampleData['order_item_id'] = OrderItem::query()->value('id');
            }
            // Le FOLD de cette mission va directement aux tâches labo du jalon.
            $this->labLinker->linkSample(Sample::query()->create($sampleData));
            $created++;
        }

        return $created;
    }
}
