<?php

namespace App\Services;

use App\Models\Catalogue\Article;
use App\Models\JalonProduct;
use App\Models\MissionTask;
use App\Models\OrdreMission;
use Illuminate\Support\Facades\DB;

/**
 * Réf. labo (remarque V6 n° 2) : numérotation automatique par groupe d'articles et par année,
 * format « 0001/ID/2026 ». Chaque groupe a son compteur, remis à zéro chaque année ; les compteurs
 * des années passées sont conservés.
 *
 * Un numéro par jalon traité (ex. « Identification sable » → 0001/ID/2026) : attribué à la
 * réception du jalon et repris par toutes les tâches labo de ce jalon dans l'ordre de mission.
 * Le groupe vient du jalon du devis (code S2G : IdSB, CC, EmB…), à défaut de l'article de la ligne.
 */
class LabReferenceService
{
    public function __construct(private readonly DevisJalonResolver $jalonResolver) {}

    public function assign(MissionTask $task): ?string
    {
        if ($task->lab_reference) {
            return $task->lab_reference;
        }
        $context = $this->context($task);
        if ($context === null) {
            return null;
        }
        [$omId, $jalonKey, $group] = $context;

        return DB::transaction(function () use ($task, $omId, $jalonKey, $group) {
            $locked = MissionTask::query()->lockForUpdate()->find($task->id);
            if (! $locked || $locked->lab_reference) {
                return $locked?->lab_reference;
            }
            // Même jalon, même ordre de mission : même Réf. labo.
            $reference = $this->siblingReference($locked, $omId, $jalonKey)
                ?? $this->next($group, (int) now()->format('Y'));
            $locked->update(['lab_reference' => $reference]);
            $task->lab_reference = $reference;

            return $reference;
        });
    }

    public function next(string $group, int $year): string
    {
        return DB::transaction(function () use ($group, $year) {
            $row = DB::table('lab_reference_counters')
                ->where('group_code', $group)->where('year', $year)
                ->lockForUpdate()->first();
            if (! $row) {
                DB::table('lab_reference_counters')->insertOrIgnore([
                    'group_code' => $group, 'year' => $year, 'last_value' => 0,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
                $row = DB::table('lab_reference_counters')
                    ->where('group_code', $group)->where('year', $year)
                    ->lockForUpdate()->first();
            }
            $value = (int) $row->last_value + 1;
            DB::table('lab_reference_counters')->where('id', $row->id)
                ->update(['last_value' => $value, 'updated_at' => now()]);

            return self::format($value, $group, $year);
        });
    }

    public static function format(int $value, string $group, int $year): string
    {
        return str_pad((string) $value, 4, '0', STR_PAD_LEFT).'/'.$group.'/'.$year;
    }

    /** @return array{0: int, 1: string, 2: string}|null [ordre de mission, clé du jalon, code groupe] */
    private function context(MissionTask $task): ?array
    {
        $task->loadMissing([
            'ordreMissionLigne.ordreMission.bonCommande.quote',
            'ordreMissionLigne.article',
            'ordreMissionLigne.bonCommandeLigne',
        ]);
        $ligne = $task->ordreMissionLigne;
        $om = $ligne?->ordreMission;
        if (! $ligne || $om?->type !== OrdreMission::TYPE_LABO) {
            return null;
        }

        $jalon = $this->jalonOf($task);
        $group = null;
        if ($jalon !== null) {
            $jalonArticle = ! empty($jalon['ref_article_id'])
                ? Article::query()->find((int) $jalon['ref_article_id'])
                : null;
            $jalonArticle ??= ! empty($jalon['code'])
                ? Article::query()->where('code', $jalon['code'])->where('kind', Article::KIND_JALON)->first()
                : null;
            $group = $this->groupCode($jalonArticle);
        }
        $group ??= $this->groupCode($ligne->article);
        // Produit rattaché à des jalons du catalogue partageant un même groupe (ex. CC et CC-V).
        if ($group === null && $ligne->ref_article_id) {
            $groups = Article::query()
                ->whereIn('id', JalonProduct::query()->where('product_article_id', $ligne->ref_article_id)->pluck('jalon_article_id'))
                ->whereNotNull('groupe_code')
                ->pluck('groupe_code')->map(fn ($g) => strtoupper((string) $g))->unique();
            $group = $groups->count() === 1 ? $groups->first() : null;
        }
        if ($group === null) {
            return null;
        }

        $jalonKey = $jalon !== null && ($jalon['id'] ?? '') !== '' ? 'j:'.$jalon['id'] : 'l:'.$ligne->id;

        return [(int) $om->id, $jalonKey, $group];
    }

    /** @return array{id: string, code: string|null, ref_article_id?: int|null}|null */
    private function jalonOf(MissionTask $task): ?array
    {
        $ligne = $task->ordreMissionLigne;
        $bc = $ligne?->ordreMission?->bonCommande;
        $jalons = $bc?->quote?->meta['devis_jalons'] ?? [];
        if ($ligne?->devis_jalon_id) {
            foreach ($jalons as $j) {
                if ((string) ($j['id'] ?? '') === (string) $ligne->devis_jalon_id) {
                    return [
                        'id' => (string) $j['id'],
                        'code' => $j['s2g_code'] ?? null,
                        'ref_article_id' => isset($j['ref_article_id']) ? (int) $j['ref_article_id'] : null,
                    ];
                }
            }
        }
        $resolved = $this->jalonResolver->jalonsForLigne($bc, $ligne?->bonCommandeLigne)[0] ?? null;
        if ($resolved === null) {
            return null;
        }
        foreach ($jalons as $j) {
            if ((string) ($j['id'] ?? '') === $resolved['id']) {
                $resolved['ref_article_id'] = isset($j['ref_article_id']) ? (int) $j['ref_article_id'] : null;
            }
        }

        return $resolved;
    }

    private function siblingReference(MissionTask $task, int $omId, string $jalonKey): ?string
    {
        $siblings = MissionTask::query()
            ->whereKeyNot($task->id)
            ->whereNotNull('lab_reference')
            ->whereHas('ordreMissionLigne', fn ($q) => $q->where('ordre_mission_id', $omId))
            ->get();
        foreach ($siblings as $sibling) {
            // La tâche Rapport porte une réf. agrégée (« A, B ») : jamais reprise comme réf. de groupe.
            if (OperationChainService::isRapportTask($sibling)) {
                continue;
            }
            $context = $this->context($sibling);
            if ($context !== null && $context[1] === $jalonKey) {
                return $sibling->lab_reference;
            }
        }

        return null;
    }

    private function groupCode(?Article $article): ?string
    {
        $code = strtoupper(trim((string) ($article?->groupe_code ?? '')));

        return $code !== '' ? $code : null;
    }
}
