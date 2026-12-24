<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BonCommande;
use App\Models\Catalogue\Article;
use App\Models\JalonProduct;
use App\Models\LabCentreGroup;
use App\Models\OrdreMission;
use App\Models\MissionTask;
use App\Models\ModuleSetting;
use App\Models\RapportBC;
use App\Models\RapportBCVersion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;
use App\Models\RapportBCSuivi;
use App\Models\User;
use App\Services\TaskMeasurementsPdfGenerator;
use Illuminate\Support\Str;

class RapportBCController extends Controller
{
    // ── Helpers ──────────────────────────────────────────────────────────────

    private function canRead(Request $request): bool
    {
        // Les responsables modifient déjà les rapports : ils doivent aussi pouvoir les consulter.
        $user = $request->user();

        return $user !== null && ($user->isLab() || $user->isResponsable());
    }

    private function canWrite(Request $request): bool
    {
        $user = $request->user();
        return $user && ($user->isLabAdmin() || $user->isResponsable());
    }

    private function canPublish(Request $request): bool
    {
        return $request->user()?->isLabAdmin() ?? false;
    }

    private function circuit(): \App\Services\CircuitService
    {
        return app(\App\Services\CircuitService::class);
    }

    /**
     * Refus lié au circuit de validation paramétré (rien tant que le circuit n'est pas paramétré).
     * $droit : consulter, modifier, imprimer ou transition (vers $vers).
     */
    private function refusCircuit(Request $request, RapportBC $rapport, string $droit, ?string $vers = null): ?JsonResponse
    {
        $circuit = $this->circuit();
        if (! $circuit->parametre('rapport_bc') || $circuit->statut('rapport_bc', $rapport->statut) === null) {
            return null;
        }
        $user = $request->user();
        $libelle = $circuit->libelle('rapport_bc', $rapport->statut);
        $ok = match ($droit) {
            'consulter' => $circuit->peutConsulter('rapport_bc', $rapport->statut, $user),
            'modifier' => $circuit->peutModifier('rapport_bc', $rapport->statut, $user),
            'imprimer' => $circuit->peutImprimer('rapport_bc', $rapport->statut, $user),
            default => $vers === $rapport->statut || $circuit->transitionAutorisee('rapport_bc', $rapport->statut, (string) $vers, $user),
        };
        if ($ok) {
            return null;
        }
        $message = match ($droit) {
            'consulter' => "Votre groupe n'a pas accès aux rapports au statut « {$libelle} ».",
            'modifier' => "Le statut « {$libelle} » ne vous autorise pas à modifier ce rapport.",
            'imprimer' => "Le statut « {$libelle} » n'autorise pas l'impression de ce rapport.",
            default => "Vous ne pouvez pas faire passer ce rapport du statut « {$libelle} » au statut « ".$circuit->libelle('rapport_bc', $vers).' ».',
        };

        return response()->json(['message' => $message], 403);
    }

    /** Droits de l'utilisateur sur un rapport d'après le circuit paramétré (tout est permis sans paramétrage). */
    private function droitsCircuit(RapportBC $rapport, ?User $user): array
    {
        $circuit = $this->circuit();
        $actif = $circuit->parametre('rapport_bc') && $circuit->statut('rapport_bc', $rapport->statut) !== null;

        return [
            'parametre' => $actif,
            'statut_label' => $circuit->libelle('rapport_bc', $rapport->statut),
            'modification' => ! $actif || $circuit->peutModifier('rapport_bc', $rapport->statut, $user),
            'impression' => ! $actif || $circuit->peutImprimer('rapport_bc', $rapport->statut, $user),
            'transitions' => $actif ? $circuit->transitions('rapport_bc', $rapport->statut, $user) : null,
        ];
    }

    private function formatRapport(RapportBC $rapport): array
    {
        $rapport->loadMissing([
            'bonCommande:id,numero,client_id,dossier_id,lab_centre_group_id',
            'bonCommande.client:id,name',
            'bonCommande.dossier:id,reference,titre,site_id',
            'bonCommande.dossier.site:id,name',
            'ordreMission:id,numero,type,client_id,site_id,lab_centre_group_id',
            'ordreMission.client:id,name',
            'ordreMission.site:id,name',
            'jalonArticle:id,code,libelle,groupe_code,groupe_libelle',
            'chargeAffaires:id,name',
            'createdBy:id,name',
            'versions.uploadedByUser:id,name',
            'taches',
        ]);
        $client = $rapport->ordreMission?->client ?? $rapport->bonCommande?->client;
        $site = $rapport->ordreMission?->site ?? $rapport->bonCommande?->dossier?->site;

        return [
            'id'             => $rapport->id,
            'numero'         => $rapport->numero,
            'titre'          => $rapport->titre,
            'statut'         => $rapport->statut,
            'circuit'        => $this->droitsCircuit($rapport, request()->user()),
            'notes'          => $rapport->notes,
            'bon_commande_id' => $rapport->bon_commande_id,
            'bon_commande'   => $rapport->bonCommande ? [
                'id'     => $rapport->bonCommande->id,
                'numero' => $rapport->bonCommande->numero,
            ] : null,
            'created_by'     => $rapport->createdBy ? ['id' => $rapport->createdBy->id, 'name' => $rapport->createdBy->name] : null,
            'created_at'     => $rapport->created_at?->toIso8601String(),
            'updated_at'     => $rapport->updated_at?->toIso8601String(),
            'versions'       => $rapport->versions->map(fn (RapportBCVersion $v) => $this->formatVersion($v))->values(),
            'tache_ids'      => $rapport->taches->pluck('id')->all(),
            'ordre_mission_id' => $rapport->ordre_mission_id,
            'ordre_mission'  => $rapport->ordreMission ? [
                'id'     => $rapport->ordreMission->id,
                'numero' => $rapport->ordreMission->numero,
                'type'   => $rapport->ordreMission->type,
            ] : null,
            'jalon_article_id' => $rapport->jalon_article_id,
            'jalon'          => $rapport->jalonArticle ? [
                'id'             => $rapport->jalonArticle->id,
                'code'           => $rapport->jalonArticle->code,
                'libelle'        => $rapport->jalonArticle->libelle,
                'groupe_code'    => $rapport->jalonArticle->groupe_code,
                'groupe_libelle' => $rapport->jalonArticle->groupe_libelle,
            ] : null,
            'numero_pv'      => $rapport->numero_pv,
            'reference_labo' => $rapport->reference_labo,
            'charge_affaires_id' => $rapport->charge_affaires_id,
            'charge_affaires' => $rapport->chargeAffaires ? ['id' => $rapport->chargeAffaires->id, 'name' => $rapport->chargeAffaires->name] : null,
            'page_garde_type' => $rapport->page_garde_type,
            'jalon_label'    => $rapport->jalon_label,
            'mission_task_id' => $rapport->mission_task_id,
            'reference_rapport' => $rapport->reference_rapport,
            'ref_groupe_code' => $rapport->ref_groupe_code,
            'client'         => $client ? ['id' => $client->id, 'name' => $client->name] : null,
            'chantier'       => $site ? ['id' => $site->id, 'name' => $site->name] : null,
        ];
    }

    private function formatVersion(RapportBCVersion $v): array
    {
        return [
            'id'                => $v->id,
            'version_number'    => $v->version_number,
            'kind'              => $v->kind ?? RapportBCVersion::KIND_UPLOAD,
            'original_filename' => $v->original_filename,
            'file_size'         => $v->file_size,
            'file_hash'         => $v->file_hash,
            'upload_notes'      => $v->upload_notes,
            'has_file'          => (bool) $v->file_path,
            'uploaded_by'       => $v->uploadedByUser ? ['id' => $v->uploadedByUser->id, 'name' => $v->uploadedByUser->name] : null,
            'created_at'        => $v->created_at?->toIso8601String(),
        ];
    }

    // ── Signalétique et référence rapport ─────────────────────────────────────

    private const SIGNALETIQUE_FIELDS = [
        'ordre_mission_id', 'jalon_article_id', 'numero_pv', 'reference_labo', 'charge_affaires_id', 'page_garde_type',
    ];

    /** Identifiants des tâches d'un ordre de mission. */
    private function ordreMissionTaskIds(int $ordreMissionId): array
    {
        return MissionTask::query()
            ->join('ordre_mission_lignes', 'ordre_mission_lignes.id', '=', 'mission_tasks.ordre_mission_ligne_id')
            ->where('ordre_mission_lignes.ordre_mission_id', $ordreMissionId)
            ->pluck('mission_tasks.id')
            ->all();
    }

    private function centreCode(?int $ordreMissionId, ?int $bonCommandeId): ?string
    {
        $groupId = null;
        if ($ordreMissionId) {
            $groupId = OrdreMission::query()->whereKey($ordreMissionId)->value('lab_centre_group_id');
        }
        if (! $groupId && $bonCommandeId) {
            $groupId = BonCommande::query()->whereKey($bonCommandeId)->value('lab_centre_group_id');
        }
        $code = $groupId ? LabCentreGroup::query()->whereKey($groupId)->value('code') : null;

        return $code ? strtoupper(trim($code)) : null;
    }

    /**
     * Calcule les morceaux de la référence (centre, initiales, groupe) à partir de la signalétique.
     *
     * @return array{centre: ?string, initiales: ?string, groupe: ?string}
     */
    private function referenceParts(?int $ordreMissionId, ?int $bonCommandeId, ?int $chargeId, ?int $jalonId, ?string $groupeOverride): array
    {
        $initiales = $chargeId ? RapportBC::initialesFromName(User::query()->whereKey($chargeId)->value('name')) : null;
        $groupe = $groupeOverride ? strtoupper(trim($groupeOverride)) : null;
        if (! $groupe && $jalonId) {
            $g = Article::query()->whereKey($jalonId)->value('groupe_code');
            $groupe = $g ? strtoupper(trim($g)) : null;
        }

        return [
            'centre'    => $this->centreCode($ordreMissionId, $bonCommandeId),
            'initiales' => $initiales ?: null,
            'groupe'    => $groupe ?: null,
        ];
    }

    /** Applique la signalétique et (re)génère la référence rapport quand tous ses éléments sont connus. */
    private function applySignaletique(RapportBC $rapport, array $data): void
    {
        foreach (self::SIGNALETIQUE_FIELDS as $field) {
            if (array_key_exists($field, $data)) {
                $value = $data[$field];
                $rapport->{$field} = is_string($value) ? (trim($value) === '' ? null : trim($value)) : $value;
            }
        }
        if (array_key_exists('ref_groupe_code', $data)) {
            $rapport->ref_groupe_code = $data['ref_groupe_code'] ? strtoupper(trim($data['ref_groupe_code'])) : null;
        }

        // Référence saisie à la main : on la garde telle quelle et on en retient le séquentiel.
        $manual = array_key_exists('reference_rapport', $data) ? trim((string) $data['reference_rapport']) : null;
        if ($manual !== null && $manual !== '' && $manual !== (string) $rapport->reference_rapport) {
            $rapport->reference_rapport = $manual;
            if ($parsed = RapportBC::parseReference($manual)) {
                $rapport->ref_centre_code = $parsed['centre'];
                $rapport->ref_initiales = $parsed['initiales'];
                $rapport->ref_groupe_code = $parsed['groupe'];
                $rapport->ref_sequence = $parsed['sequence'];
                $rapport->ref_year = $parsed['year'];
            }
            $rapport->save();

            return;
        }

        $parts = $this->referenceParts(
            $rapport->ordre_mission_id,
            $rapport->bon_commande_id,
            $rapport->charge_affaires_id,
            $rapport->jalon_article_id,
            array_key_exists('ref_groupe_code', $data) ? $rapport->ref_groupe_code : null,
        );
        if (! $parts['groupe'] && $rapport->ref_groupe_code) {
            // Jalon sans code de groupe : on garde le code saisi précédemment.
            $parts['groupe'] = $rapport->ref_groupe_code;
        }

        if ($parts['centre'] && $parts['initiales'] && $parts['groupe']) {
            $year = $rapport->ref_year ?: (int) now()->year;
            $keepSequence = $rapport->ref_sequence
                && $rapport->ref_groupe_code === $parts['groupe']
                && (int) $rapport->ref_year === $year;
            $sequence = $keepSequence
                ? (int) $rapport->ref_sequence
                : RapportBC::nextRefSequence($parts['groupe'], $year, $rapport->exists ? $rapport->id : null);

            $rapport->ref_centre_code = $parts['centre'];
            $rapport->ref_initiales = $parts['initiales'];
            $rapport->ref_groupe_code = $parts['groupe'];
            $rapport->ref_sequence = $sequence;
            $rapport->ref_year = $year;
            $rapport->reference_rapport = RapportBC::formatReference($parts['centre'], $parts['initiales'], $sequence, $parts['groupe'], $year);
        }

        $rapport->save();
    }

    /** Listes pour la fiche : ordres de mission, chargés d'affaires, types de page de garde. */
    public function signaletiqueOptions(Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $centres = LabCentreGroup::query()->pluck('code', 'id');

        $oms = OrdreMission::query()
            ->whereNotNull('bon_commande_id')
            ->with(['bonCommande:id,numero', 'client:id,name', 'site:id,name'])
            ->orderByDesc('id')
            ->limit(1000)
            ->get(['id', 'numero', 'type', 'statut', 'bon_commande_id', 'client_id', 'site_id', 'lab_centre_group_id'])
            ->map(fn (OrdreMission $om) => [
                'id'           => $om->id,
                'numero'       => $om->numero,
                'type'         => $om->type,
                'statut'       => $om->statut,
                'bon_commande' => $om->bonCommande ? ['id' => $om->bonCommande->id, 'numero' => $om->bonCommande->numero] : null,
                'client'       => $om->client ? ['id' => $om->client->id, 'name' => $om->client->name] : null,
                'chantier'     => $om->site ? ['id' => $om->site->id, 'name' => $om->site->name] : null,
                'centre_code'  => $om->lab_centre_group_id ? ($centres[$om->lab_centre_group_id] ?? null) : null,
            ])->values();

        $charges = User::query()
            ->whereNotIn('role', ['client', 'site_contact'])
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name, 'initiales' => RapportBC::initialesFromName($u->name)])
            ->values();

        $pageGarde = collect(RapportBC::PAGE_GARDE_TYPES)
            ->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values();

        return response()->json([
            'ordres_mission'   => $oms,
            'charges_affaires' => $charges,
            'page_garde_types' => $pageGarde,
        ]);
    }

    /** Jalons proposés : ceux dont les produits figurent dans les ordres de mission du BC, puis les autres. */
    public function jalonOptions(Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $omId = $request->integer('ordre_mission_id') ?: null;
        $bcId = $request->integer('bon_commande_id') ?: null;
        if (! $bcId && $omId) {
            $bcId = OrdreMission::query()->whereKey($omId)->value('bon_commande_id');
        }

        $suggested = [];
        if ($bcId) {
            $productIds = DB::table('ordre_mission_lignes')
                ->join('ordres_mission', 'ordres_mission.id', '=', 'ordre_mission_lignes.ordre_mission_id')
                ->where('ordres_mission.bon_commande_id', $bcId)
                ->whereNotNull('ordre_mission_lignes.ref_article_id')
                ->pluck('ordre_mission_lignes.ref_article_id')
                ->unique()
                ->all();
            if ($productIds) {
                $suggested = JalonProduct::query()
                    ->whereIn('product_article_id', $productIds)
                    ->pluck('jalon_article_id')
                    ->unique()
                    ->all();
            }
        }

        $jalons = Article::query()
            ->where('kind', 'jalon')
            ->where('actif', true)
            ->orderBy('libelle')
            ->get(['id', 'code', 'libelle', 'groupe_code', 'groupe_libelle'])
            ->map(fn (Article $a) => [
                'id'             => $a->id,
                'code'           => $a->code,
                'libelle'        => $a->libelle,
                'groupe_code'    => $a->groupe_code,
                'groupe_libelle' => $a->groupe_libelle,
                'suggested'      => in_array($a->id, $suggested, true),
            ])
            ->sortBy(fn ($j) => $j['suggested'] ? 0 : 1)
            ->values();

        return response()->json($jalons);
    }

    /** Aperçu de la référence qui sera attribuée (le numéro définitif est fixé à l'enregistrement). */
    public function referencePreview(Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $rapportId = $request->integer('rapport_id') ?: null;
        $rapport = $rapportId ? RapportBC::query()->find($rapportId) : null;
        $omId = $request->integer('ordre_mission_id') ?: null;
        $bcId = $request->integer('bon_commande_id') ?: ($rapport?->bon_commande_id);
        if (! $bcId && $omId) {
            $bcId = OrdreMission::query()->whereKey($omId)->value('bon_commande_id');
        }

        $parts = $this->referenceParts(
            $omId,
            $bcId,
            $request->integer('charge_affaires_id') ?: null,
            $request->integer('jalon_article_id') ?: null,
            $request->string('ref_groupe_code')->toString() ?: null,
        );

        $missing = [];
        if (! $parts['centre']) {
            $missing[] = 'centre';
        }
        if (! $parts['initiales']) {
            $missing[] = "chargé d'affaires";
        }
        if (! $parts['groupe']) {
            $missing[] = "groupe d'articles (jalon)";
        }

        $reference = null;
        if (! $missing) {
            $year = $rapport?->ref_year ?: (int) now()->year;
            $sequence = ($rapport && $rapport->ref_sequence && $rapport->ref_groupe_code === $parts['groupe'] && (int) $rapport->ref_year === $year)
                ? (int) $rapport->ref_sequence
                : RapportBC::nextRefSequence($parts['groupe'], $year, $rapport?->id);
            $reference = RapportBC::formatReference($parts['centre'], $parts['initiales'], $sequence, $parts['groupe'], $year);
        }

        return response()->json([
            'reference' => $reference,
            'parts'     => $parts,
            'missing'   => $missing,
        ]);
    }

    // ── Circuit du rapport (remarques V8) ─────────────────────────────────────

    /** GET /rapport-bc/by-task/{task} — rapport de mission rattaché à une tâche Rapport. */
    public function byTask(Request $request, MissionTask $task): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        // V9 n° 1 : PV et réf. labo repris des autres tâches de l'opération.
        app(\App\Services\RapportTaskSyncService::class)->syncRapportTask($task);
        $rapport = RapportBC::query()->where('mission_task_id', $task->id)->latest('id')->first();

        return response()->json([
            'rapport' => $rapport ? $this->formatRapport($rapport) : null,
            'numero_pv' => implode(', ', array_map('strval', $task->pv_numbers ?? [])) ?: null,
            'reference_labo' => $task->lab_reference,
        ]);
    }

    /**
     * POST /mission-tasks/{task}/referencement — le responsable (contrôle ou labo) joint le
     * rapport à sa tâche Rapport et la transmet à l'assistante technique (statut Référencement).
     */
    public function sendToReferencement(Request $request, MissionTask $task, \App\Services\OperationsService $operations): JsonResponse
    {
        $user = $request->user();
        if (! $this->canWrite($request) && (int) $task->assigned_user_id !== (int) $user?->id) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $existing = RapportBC::query()->where('mission_task_id', $task->id)->latest('id')->first();
        if ($existing && $existing->statut !== RapportBC::STATUT_REFERENCEMENT && $existing->reference_rapport) {
            return response()->json(['message' => 'Ce rapport est déjà référencé ('.$existing->reference_rapport.').'], 422);
        }
        $hasSource = $existing?->versions()->where('kind', RapportBCVersion::KIND_SOURCE)->exists() ?? false;

        $data = $request->validate([
            'file'            => ($hasSource ? 'nullable' : 'required').'|file|max:51200',
            'titre'           => 'nullable|string|max:255',
            'numero_pv'       => 'nullable|string|max:80',
            'reference_labo'  => 'nullable|string|max:80',
            'page_garde_type' => 'nullable|string|in:'.implode(',', array_keys(RapportBC::PAGE_GARDE_TYPES)),
        ]);

        $task->loadMissing('ordreMissionLigne.ordreMission', 'ordreMissionLigne.bonCommandeLigne.bonCommande');
        $omLine = $task->ordreMissionLigne;
        $om = $omLine?->ordreMission;
        $bcLine = $omLine?->bonCommandeLigne;
        $bc = $bcLine?->bonCommande ?? ($om?->bon_commande_id ? BonCommande::query()->find($om->bon_commande_id) : null);
        if (! $bc) {
            return response()->json(['message' => "Cette tâche n'est rattachée à aucun bon de commande."], 422);
        }
        $jalon = $bcLine ? $operations->jalonForLigne($bc, $bcLine) : null;
        app(\App\Services\RapportTaskSyncService::class)->syncRapportTask($task);
        $pvDefault = implode(', ', array_map('strval', $task->pv_numbers ?? [])) ?: null;
        $isLabo = $om?->type === OrdreMission::TYPE_LABO;

        $rapport = DB::transaction(function () use ($existing, $bc, $om, $task, $jalon, $data, $user, $pvDefault, $isLabo, $request) {
            $rapport = $existing ?? new RapportBC([
                'numero'          => RapportBC::nextNumero(),
                'bon_commande_id' => $bc->id,
                'created_by'      => $user?->id,
            ]);
            $rapport->fill([
                'ordre_mission_id' => $om?->id,
                'mission_task_id'  => $task->id,
                'jalon_key'        => $jalon['key'] ?? null,
                'jalon_label'      => $jalon['label'] ?? null,
                'jalon_article_id' => $jalon['ref_article_id'] ?? $rapport->jalon_article_id,
                'titre'            => ($data['titre'] ?? null) ?: ($rapport->titre ?: ($jalon['label'] ?? null)),
                'numero_pv'        => ($data['numero_pv'] ?? null) ?: ($rapport->numero_pv ?: $pvDefault),
                'reference_labo'   => ($data['reference_labo'] ?? null) ?: ($rapport->reference_labo ?: $task->lab_reference),
                'page_garde_type'  => ($data['page_garde_type'] ?? null) ?: ($rapport->page_garde_type ?: ($isLabo ? 'laboratoire' : 'in_situ')),
                'statut'           => RapportBC::STATUT_REFERENCEMENT,
            ]);
            if (! $rapport->jalon_article_id && ! empty($jalon['groupe_code']) && ! $rapport->ref_groupe_code) {
                $rapport->ref_groupe_code = strtoupper((string) $jalon['groupe_code']);
            }
            $rapport->save();
            $rapport->taches()->syncWithoutDetaching([$task->id]);

            if ($request->hasFile('file')) {
                $file = $request->file('file');
                $last = $rapport->versions()->orderByDesc('version_number')->first();
                RapportBCVersion::query()->create([
                    'rapport_bc_id'     => $rapport->id,
                    'version_number'    => ($last?->version_number ?? 0) + 1,
                    'kind'              => RapportBCVersion::KIND_SOURCE,
                    'file_path'         => $file->store("rapport-bc/{$rapport->id}", 'local'),
                    'original_filename' => $file->getClientOriginalName(),
                    'file_hash'         => md5_file($file->getRealPath()) ?: null,
                    'file_size'         => $file->getSize(),
                    'uploaded_by'       => $user?->id,
                    'upload_notes'      => 'Rapport joint par le responsable',
                    'created_at'        => now(),
                ]);
            }

            if (! in_array($task->statut, [MissionTask::STATUT_DONE, MissionTask::STATUT_VALIDATED], true)) {
                $task->update(['statut' => MissionTask::STATUT_DONE, 'completed_at' => $task->completed_at ?? now()]);
                app(\App\Services\MissionTaskStatusService::class)->syncOrdreMissionFromTask($task);
            }

            $rapport->suivis()->create([
                'user_id'     => $user?->id,
                'type'        => 'statut_change',
                'message'     => 'Rapport transmis en référencement depuis la tâche '.($task->unique_number ?? '#'.$task->id).'.',
                'statut_from' => $existing?->statut,
                'statut_to'   => RapportBC::STATUT_REFERENCEMENT,
            ]);

            return $rapport;
        });

        return response()->json($this->formatRapport($rapport->fresh()), $existing ? 200 : 201);
    }

    /**
     * POST /rapport-bc/{id}/referencer — l'assistante technique choisit le chargé d'affaires :
     * génération de la référence, de la page de garde et du document final (page de garde + rapport).
     */
    public function referencer(Request $request, RapportBC $rapportBC, \App\Services\RapportPageGardeService $pageGarde): JsonResponse
    {
        if (! $this->canWrite($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'transition', RapportBC::STATUT_VALIDE)) {
            return $refus;
        }
        $data = $request->validate([
            'charge_affaires_id' => 'required|integer|exists:users,id',
            'page_garde_type'    => 'sometimes|nullable|string|in:'.implode(',', array_keys(RapportBC::PAGE_GARDE_TYPES)),
            'ref_groupe_code'    => 'sometimes|nullable|string|max:20|regex:/^[A-Za-z0-9]+$/',
            'reference_rapport'  => 'sometimes|nullable|string|max:80',
        ]);

        $statutFrom = $rapportBC->statut;
        $this->applySignaletique($rapportBC, $data);
        $rapportBC->refresh();
        if (! $rapportBC->reference_rapport) {
            $parts = $this->referenceParts($rapportBC->ordre_mission_id, $rapportBC->bon_commande_id, $rapportBC->charge_affaires_id, $rapportBC->jalon_article_id, $rapportBC->ref_groupe_code);
            $missing = array_keys(array_filter(['centre' => ! $parts['centre'], "chargé d'affaires" => ! $parts['initiales'], "code du groupe d'articles" => ! $parts['groupe']]));

            return response()->json(['message' => 'Référence impossible à générer, il manque : '.implode(', ', $missing).'.', 'missing' => $missing], 422);
        }

        $result = $pageGarde->buildFinal($rapportBC, $request->user()?->id);

        DB::transaction(function () use ($rapportBC, $request, $statutFrom, $result) {
            $rapportBC->update(['statut' => RapportBC::STATUT_VALIDE]);
            $task = $rapportBC->missionTask;
            if ($task && $task->statut !== MissionTask::STATUT_VALIDATED) {
                $task->update(['statut' => MissionTask::STATUT_VALIDATED, 'validated_at' => now(), 'validated_by' => $request->user()?->id]);
                app(\App\Services\MissionTaskStatusService::class)->syncOrdreMissionFromTask($task);
            }
            $rapportBC->suivis()->create([
                'user_id'     => $request->user()?->id,
                'type'        => 'validation',
                'message'     => 'Référencé : '.$rapportBC->reference_rapport.($result['merged'] ? ' — page de garde fusionnée avec le rapport.' : ' — '.$result['message']),
                'statut_from' => $statutFrom,
                'statut_to'   => RapportBC::STATUT_VALIDE,
            ]);
        });

        return response()->json([
            'rapport' => $this->formatRapport($rapportBC->fresh()),
            'merged'  => $result['merged'],
            'message' => $result['message'],
        ]);
    }

    /** GET /rapport-bc/{id}/page-garde — page de garde seule (selon le type choisi). */
    public function pageGarde(Request $request, RapportBC $rapportBC, \App\Services\RapportPageGardeService $pageGarde)
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'imprimer')) {
            return $refus;
        }
        $pdf = $pageGarde->coverPdf($rapportBC);
        $name = 'Page-de-garde-'.preg_replace('/[^A-Za-z0-9._-]+/', '-', (string) ($rapportBC->reference_rapport ?: $rapportBC->numero)).'.pdf';

        return response($pdf, 200, [
            'Content-Type'        => 'application/pdf',
            'Content-Disposition' => 'inline; filename="'.$name.'"',
        ]);
    }

    /**
     * GET /rapport-bc/{id}/final-pdf — document complet généré à la volée : page de garde du type
     * choisi + rapport joint, en un seul PDF (téléchargement et impression, remarque V9 n° 2).
     */
    public function finalPdf(Request $request, RapportBC $rapportBC, \App\Services\RapportPageGardeService $pageGarde)
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'imprimer')) {
            return $refus;
        }
        $result = $pageGarde->finalPdf($rapportBC);
        $name = $pageGarde->finalFilename($rapportBC);
        $disposition = $request->query('disposition') === 'attachment' ? 'attachment' : 'inline';

        return response($result['bytes'], 200, [
            'Content-Type'        => 'application/pdf',
            'Content-Disposition' => $disposition.'; filename="'.$name.'"',
            'X-Rapport-Merged'    => $result['merged'] ? '1' : '0',
        ]);
    }

    // ── Liste globale des rapports ────────────────────────────────────────────

    public function index(Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Unauthorized'], 403);
        }

        $q      = trim((string) $request->get('q', ''));
        $statut = (string) $request->get('statut', '');

        $query = RapportBC::with([
            'bonCommande:id,numero,client_id,dossier_id',
            'bonCommande.client:id,name',
            'bonCommande.dossier:id,site_id',
            'bonCommande.dossier.site:id,name',
            'ordreMission:id,numero,client_id,site_id',
            'ordreMission.client:id,name',
            'ordreMission.site:id,name',
            'jalonArticle:id,libelle',
            'missionTask:id,pv_numbers,lab_reference',
            'createdBy:id,name',
            'versions' => fn ($q) => $q->orderByDesc('version_number')->limit(1),
        ])->withCount('taches');

        if ($q !== '') {
            $query->where(function ($sq) use ($q) {
                $sq->where('numero', 'like', "%{$q}%")
                   ->orWhere('titre', 'like', "%{$q}%")
                   ->orWhere('reference_rapport', 'like', "%{$q}%")
                   ->orWhere('numero_pv', 'like', "%{$q}%")
                   ->orWhere('reference_labo', 'like', "%{$q}%");
            });
        }
        if ($statut !== '') {
            $query->where('statut', $statut);
        }
        // Circuit paramétré : les statuts que le groupe de l'utilisateur ne consulte pas sont masqués.
        if ($this->circuit()->parametre('rapport_bc') && ($masques = $this->circuit()->codesMasques('rapport_bc', $request->user())) !== []) {
            $query->whereNotIn('statut', $masques);
        }

        $rows = $query->latest()->get()->map(function (RapportBC $r) {
            $latest = $r->versions->first();
            $client = $r->ordreMission?->client ?? $r->bonCommande?->client;
            $site = $r->ordreMission?->site ?? $r->bonCommande?->dossier?->site;
            $taskPv = implode(', ', array_map('strval', $r->missionTask?->pv_numbers ?? [])) ?: null;

            return [
                'id'              => $r->id,
                'numero'          => $r->numero,
                'titre'           => $r->titre,
                'reference_rapport' => $r->reference_rapport,
                'statut'          => $r->statut,
                'bon_commande_id' => $r->bon_commande_id,
                'bon_commande'    => $r->bonCommande ? ['id' => $r->bonCommande->id, 'numero' => $r->bonCommande->numero] : null,
                'created_by'      => $r->createdBy ? ['id' => $r->createdBy->id, 'name' => $r->createdBy->name] : null,
                'taches_count'    => $r->taches_count ?? 0,
                // File « À référencer » (V9 n° 2) : informations reprises des tâches et de l'OM.
                'client'          => $client ? ['id' => $client->id, 'name' => $client->name] : null,
                'chantier'        => $site ? ['id' => $site->id, 'name' => $site->name] : null,
                'numero_pv'       => $r->numero_pv ?: $taskPv,
                'reference_labo'  => $r->reference_labo ?: $r->missionTask?->lab_reference,
                'jalon_label'     => $r->jalon_label ?: $r->jalonArticle?->libelle,
                'ordre_mission'   => $r->ordreMission ? ['id' => $r->ordreMission->id, 'numero' => $r->ordreMission->numero] : null,
                'page_garde_type' => $r->page_garde_type,
                'latest_version'  => $latest ? $this->formatVersion($latest) : null,
                'created_at'      => $r->created_at?->toIso8601String(),
                'updated_at'      => $r->updated_at?->toIso8601String(),
            ];
        });

        return response()->json($rows);
    }

    // ── Statuts config ───────────────────────────────────────────────────────

    public function statuts(): JsonResponse
    {
        return response()->json(RapportBC::getStatuts());
    }

    public function updateStatutsConfig(Request $request): JsonResponse
    {
        if (! $this->canPublish($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $data = $request->validate([
            'statuts' => 'required|array|min:1',
            'statuts.*' => 'required|string|max:50',
        ]);
        $row = ModuleSetting::query()->firstOrNew(['module_key' => 'rapport_bc']);
        $row->settings = array_merge($row->settings ?? [], ['statuts' => $data['statuts']]);
        $row->save();
        return response()->json(RapportBC::getStatuts());
    }

    // ── Liste BCs avec leurs rapports ────────────────────────────────────────

    public function bcsWithRapports(Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $bcs = BonCommande::query()
            ->select(['id', 'numero', 'statut', 'client_id', 'dossier_id', 'created_at'])
            ->with(['client:id,name', 'dossier:id,reference'])
            ->withCount([
                'rapportBCs',
                'ordresMission as finished_tasks_count' => function ($q) {
                    $q->join('ordre_mission_lignes', 'ordre_mission_lignes.ordre_mission_id', '=', 'ordres_mission.id')
                      ->join('mission_tasks', 'mission_tasks.ordre_mission_ligne_id', '=', 'ordre_mission_lignes.id')
                      ->whereIn('mission_tasks.statut', [MissionTask::STATUT_DONE, MissionTask::STATUT_VALIDATED]);
                },
            ])
            ->orderByDesc('created_at')
            ->get();

        return response()->json($bcs);
    }

    // ── Tâches finalisées d'un BC ─────────────────────────────────────────────

    public function bcTaches(Request $request, BonCommande $bonCommande): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $tasks = MissionTask::query()
            ->select([
                'mission_tasks.id',
                'mission_tasks.statut',
                'mission_tasks.created_at',
                'mission_tasks.updated_at',
                'mission_tasks.ordre_mission_ligne_id',
                'mission_tasks.assigned_user_id',
                'mission_tasks.planned_date',
                'mission_tasks.completed_at',
            ])
            ->join('ordre_mission_lignes', 'ordre_mission_lignes.id', '=', 'mission_tasks.ordre_mission_ligne_id')
            ->join('ordres_mission', 'ordres_mission.id', '=', 'ordre_mission_lignes.ordre_mission_id')
            ->where('ordres_mission.bon_commande_id', $bonCommande->id)
            ->with([
                'ordreMissionLigne:id,libelle,ordre_mission_id',
                'assignedUser:id,name',
            ])
            ->get();

        return response()->json($tasks->map(fn (MissionTask $t) => [
            'id'            => $t->id,
            'libelle'       => $t->ordreMissionLigne?->libelle,
            'statut'        => $t->statut,
            'planned_date'  => $t->planned_date,
            'completed_at'  => $t->completed_at?->toIso8601String(),
            'assigned_user' => $t->assignedUser ? ['id' => $t->assignedUser->id, 'name' => $t->assignedUser->name] : null,
            'created_at'    => $t->created_at?->toIso8601String(),
        ])->values());
    }

    // ── CRUD rapports ─────────────────────────────────────────────────────────

    public function indexByBc(Request $request, BonCommande $bonCommande): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $rapports = RapportBC::query()
            ->where('bon_commande_id', $bonCommande->id)
            ->with(['createdBy:id,name', 'versions' => fn ($q) => $q->orderByDesc('version_number')->limit(1)])
            ->withCount('taches')
            ->orderByDesc('created_at')
            ->get();

        return response()->json($rapports->map(fn (RapportBC $r) => [
            'id'              => $r->id,
            'numero'          => $r->numero,
            'titre'           => $r->titre,
            'statut'          => $r->statut,
            'taches_count'    => $r->taches_count,
            'created_by'      => $r->createdBy ? ['id' => $r->createdBy->id, 'name' => $r->createdBy->name] : null,
            'latest_version'  => $r->versions->first() ? $this->formatVersion($r->versions->first()) : null,
            'created_at'      => $r->created_at?->toIso8601String(),
        ])->values());
    }

    public function store(Request $request, BonCommande $bonCommande): JsonResponse
    {
        if (! $this->canWrite($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $data = $request->validate([
            'titre'      => 'nullable|string|max:255',
            'statut'     => 'nullable|string|max:50',
            'notes'      => 'nullable|string',
            'tache_ids'  => 'nullable|array',
            'tache_ids.*' => 'integer',
            'ordre_mission_id'   => 'sometimes|nullable|integer|exists:ordres_mission,id',
            'jalon_article_id'   => 'sometimes|nullable|integer|exists:ref_articles,id',
            'numero_pv'          => 'sometimes|nullable|string|max:80',
            'reference_labo'     => 'sometimes|nullable|string|max:80',
            'charge_affaires_id' => 'sometimes|nullable|integer|exists:users,id',
            'page_garde_type'    => 'sometimes|nullable|string|in:'.implode(',', array_keys(RapportBC::PAGE_GARDE_TYPES)),
            'ref_groupe_code'    => 'sometimes|nullable|string|max:20|regex:/^[A-Za-z0-9]+$/',
            'reference_rapport'  => 'sometimes|nullable|string|max:80',
        ]);

        if (! empty($data['ordre_mission_id'])) {
            $om = OrdreMission::query()->find($data['ordre_mission_id']);
            if ($om && (int) $om->bon_commande_id !== (int) $bonCommande->id) {
                return response()->json(['message' => "L'ordre de mission choisi n'appartient pas à ce bon de commande."], 422);
            }
        }

        $rapport = DB::transaction(function () use ($bonCommande, $data, $request) {
            $rapport = RapportBC::query()->create([
                'numero'          => RapportBC::nextNumero(),
                'titre'           => $data['titre'] ?? null,
                'statut'          => $data['statut'] ?? RapportBC::STATUT_BROUILLON,
                'bon_commande_id' => $bonCommande->id,
                'created_by'      => $request->user()->id,
                'notes'           => $data['notes'] ?? null,
            ]);

            $this->applySignaletique($rapport, $data);

            if (! empty($data['tache_ids'])) {
                $rapport->taches()->sync($data['tache_ids']);
            } elseif ($rapport->ordre_mission_id) {
                // Rapport créé depuis un ordre de mission : ses tâches sont associées d'office.
                $rapport->taches()->sync($this->ordreMissionTaskIds((int) $rapport->ordre_mission_id));
            }

            return $rapport;
        });

        return response()->json($this->formatRapport($rapport->fresh()), 201);
    }

    public function show(Request $request, RapportBC $rapportBC): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'consulter')) {
            return $refus;
        }

        return response()->json($this->formatRapport($rapportBC));
    }

    public function update(Request $request, RapportBC $rapportBC): JsonResponse
    {
        if (! $this->canWrite($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $newStatut = $request->input('statut');
        $changeStatut = is_string($newStatut) && $newStatut !== '' && $newStatut !== $rapportBC->statut;
        // Circuit paramétré : le changement de statut suit les transitions autorisées au groupe de l'utilisateur,
        // et les autres modifications ne sont possibles que si le statut les autorise.
        if ($changeStatut && ($refus = $this->refusCircuit($request, $rapportBC, 'transition', $newStatut))) {
            return $refus;
        }
        $modificationRefusee = $this->refusCircuit($request, $rapportBC, 'modifier');
        if (! $changeStatut && $modificationRefusee) {
            return $modificationRefusee;
        }
        // Sans circuit paramétré : seul un administrateur peut valider ou archiver.
        if (! $this->circuit()->parametre('rapport_bc') && $newStatut && in_array($newStatut, [RapportBC::STATUT_VALIDE, RapportBC::STATUT_ARCHIVE], true)) {
            if (! $this->canPublish($request)) {
                return response()->json(['message' => 'Seul un administrateur peut valider ou archiver un rapport.'], 403);
            }
        }

        $data = $request->validate([
            'titre'      => 'sometimes|nullable|string|max:255',
            'statut'     => 'sometimes|nullable|string|max:50',
            'notes'      => 'sometimes|nullable|string',
            'tache_ids'  => 'sometimes|nullable|array',
            'tache_ids.*' => 'integer',
            'ordre_mission_id'   => 'sometimes|nullable|integer|exists:ordres_mission,id',
            'jalon_article_id'   => 'sometimes|nullable|integer|exists:ref_articles,id',
            'numero_pv'          => 'sometimes|nullable|string|max:80',
            'reference_labo'     => 'sometimes|nullable|string|max:80',
            'charge_affaires_id' => 'sometimes|nullable|integer|exists:users,id',
            'page_garde_type'    => 'sometimes|nullable|string|in:'.implode(',', array_keys(RapportBC::PAGE_GARDE_TYPES)),
            'ref_groupe_code'    => 'sometimes|nullable|string|max:20|regex:/^[A-Za-z0-9]+$/',
            'reference_rapport'  => 'sometimes|nullable|string|max:80',
        ]);

        // Statut qui n'autorise pas la modification : seul le changement de statut est appliqué.
        if ($modificationRefusee) {
            $data = array_intersect_key($data, ['statut' => true]);
        }

        if (! empty($data['ordre_mission_id'])) {
            $om = OrdreMission::query()->find($data['ordre_mission_id']);
            if ($om && (int) $om->bon_commande_id !== (int) $rapportBC->bon_commande_id) {
                return response()->json(['message' => "L'ordre de mission choisi n'appartient pas au bon de commande du rapport."], 422);
            }
        }

        $statutFrom = $rapportBC->statut;

        DB::transaction(function () use ($rapportBC, $data) {
            $rapportBC->update(array_filter([
                'titre'  => $data['titre'] ?? $rapportBC->titre,
                'statut' => $data['statut'] ?? $rapportBC->statut,
                'notes'  => array_key_exists('notes', $data) ? $data['notes'] : $rapportBC->notes,
            ], fn ($v) => $v !== null));

            $this->applySignaletique($rapportBC, $data);

            if (array_key_exists('tache_ids', $data)) {
                $rapportBC->taches()->sync($data['tache_ids'] ?? []);
            }
        });

        if (isset($data['statut']) && $data['statut'] !== $statutFrom) {
            $rapportBC->suivis()->create([
                'user_id'     => $request->user()?->id,
                'type'        => 'statut_change',
                'message'     => "Statut changé de « {$statutFrom} » vers « {$data['statut']} »",
                'statut_from' => $statutFrom,
                'statut_to'   => $data['statut'],
            ]);
        }

        return response()->json($this->formatRapport($rapportBC->fresh()));
    }

    public function destroy(Request $request, RapportBC $rapportBC): JsonResponse
    {
        if (! $this->canPublish($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'modifier')) {
            return $refus;
        }
        // Rapport déjà livré dans un BLC : le supprimer désalignerait le BLC et les Opérations.
        $bl = \App\Models\BonLivraisonLigne::query()->where('rapport_bc_id', $rapportBC->id)->with('bonLivraison:id,numero')->first();
        if ($bl) {
            return response()->json([
                'message' => 'Ce rapport figure dans le BLC '.($bl->bonLivraison?->numero ?? '').' : supprimez d\'abord ce BLC (brouillon) ou archivez le rapport.',
            ], 422);
        }

        foreach ($rapportBC->versions as $version) {
            if ($version->file_path) {
                Storage::disk('local')->delete($version->file_path);
            }
        }
        $rapportBC->delete();

        return response()->json(null, 204);
    }

    // ── Suivis ────────────────────────────────────────────────────────────────

    public function listSuivis(RapportBC $rapportBC, Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Unauthorized'], 403);
        }
        $suivis = $rapportBC->suivis()->with('user:id,name')->get()->map(fn (RapportBCSuivi $s) => [
            'id'          => $s->id,
            'type'        => $s->type,
            'message'     => $s->message,
            'statut_from' => $s->statut_from,
            'statut_to'   => $s->statut_to,
            'user'        => $s->user ? ['id' => $s->user->id, 'name' => $s->user->name] : null,
            'created_at'  => $s->created_at?->toIso8601String(),
        ]);
        return response()->json($suivis);
    }

    public function addSuivi(RapportBC $rapportBC, Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Unauthorized'], 403);
        }
        $data = $request->validate(['message' => 'required|string|max:2000']);
        $suivi = $rapportBC->suivis()->create([
            'user_id' => $request->user()?->id,
            'type'    => 'note',
            'message' => $data['message'],
        ]);
        $suivi->load('user:id,name');
        return response()->json([
            'id'          => $suivi->id,
            'type'        => $suivi->type,
            'message'     => $suivi->message,
            'statut_from' => null,
            'statut_to'   => null,
            'user'        => $suivi->user ? ['id' => $suivi->user->id, 'name' => $suivi->user->name] : null,
            'created_at'  => $suivi->created_at?->toIso8601String(),
        ], 201);
    }

    public function requestValidation(RapportBC $rapportBC, Request $request): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Unauthorized'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'transition', RapportBC::STATUT_PRELIMINAIRE)) {
            return $refus;
        }
        $data = $request->validate(['validator_id' => 'nullable|exists:users,id', 'message' => 'nullable|string|max:500']);
        $from = $rapportBC->statut;
        $rapportBC->update(['statut' => 'preliminaire']);

        $validatorName = $data['validator_id']
            ? optional(User::find($data['validator_id']))->name
            : null;

        $rapportBC->suivis()->create([
            'user_id'     => $request->user()?->id,
            'type'        => 'validation',
            'message'     => 'Demande de validation' . ($validatorName ? " auprès de {$validatorName}" : '') . ($data['message'] ? " — {$data['message']}" : ''),
            'statut_from' => $from,
            'statut_to'   => 'preliminaire',
        ]);

        return response()->json($this->formatRapport($rapportBC->fresh()));
    }

    // ── Versions (upload fichier) ─────────────────────────────────────────────

    public function uploadVersion(Request $request, RapportBC $rapportBC): JsonResponse
    {
        if (! $this->canWrite($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'modifier')) {
            return $refus;
        }

        $request->validate([
            'file'         => 'required|file|max:51200',
            'upload_notes' => 'nullable|string|max:500',
        ]);

        $file = $request->file('file');
        $hash = md5_file($file->getRealPath());

        $lastVersion = $rapportBC->versions()->orderByDesc('version_number')->first();
        $versionNumber = $lastVersion ? $lastVersion->version_number + 1 : 1;

        $path = $file->store("rapport-bc/{$rapportBC->id}", 'local');

        $version = RapportBCVersion::query()->create([
            'rapport_bc_id'     => $rapportBC->id,
            'version_number'    => $versionNumber,
            'file_path'         => $path,
            'original_filename' => $file->getClientOriginalName(),
            'file_hash'         => $hash,
            'file_size'         => $file->getSize(),
            'uploaded_by'       => $request->user()->id,
            'upload_notes'      => $request->input('upload_notes'),
            'created_at'        => now(),
        ]);

        $rapportBC->touch();

        return response()->json($this->formatVersion($version->load('uploadedByUser')), 201);
    }

    public function addTaskMeasurementsPdf(
        Request $request,
        RapportBC $rapportBC,
        MissionTask $task,
        TaskMeasurementsPdfGenerator $generator,
    ): JsonResponse {
        if (! $this->canWrite($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'modifier')) {
            return $refus;
        }
        if (! $rapportBC->taches()->whereKey($task->id)->exists()) {
            return response()->json(['message' => 'Cette tâche n’est pas associée au rapport.'], 404);
        }
        if (! $task->measures()->exists() && ! $task->testForms()->exists()) {
            return response()->json(['message' => 'Aucune mesure enregistrée pour cette tâche.'], 422);
        }

        [$bytes, $filename] = $generator->generate($task);
        $path = "rapport-bc/{$rapportBC->id}/".Str::uuid().'.pdf';
        Storage::disk('local')->put($path, $bytes);
        try {
            $version = DB::transaction(function () use ($rapportBC, $task, $request, $path, $filename, $bytes) {
                RapportBC::query()->whereKey($rapportBC->id)->lockForUpdate()->firstOrFail();
                $last = $rapportBC->versions()->orderByDesc('version_number')->first();
                return RapportBCVersion::query()->create([
                    'rapport_bc_id' => $rapportBC->id,
                    'version_number' => $last ? $last->version_number + 1 : 1,
                    'file_path' => $path,
                    'original_filename' => $filename,
                    'file_hash' => md5($bytes),
                    'file_size' => strlen($bytes),
                    'uploaded_by' => $request->user()->id,
                    'upload_notes' => 'Mesures de la tâche '.($task->unique_number ?? '#'.$task->id),
                    'created_at' => now(),
                ]);
            });
        } catch (\Throwable $error) {
            Storage::disk('local')->delete($path);
            throw $error;
        }
        $rapportBC->touch();

        return response()->json($this->formatVersion($version->load('uploadedByUser')), 201);
    }

    public function downloadVersion(Request $request, RapportBC $rapportBC, RapportBCVersion $version): StreamedResponse|JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'imprimer')) {
            return $refus;
        }

        if (! $version->file_path || ! Storage::disk('local')->exists($version->file_path)) {
            return response()->json(['message' => 'Fichier introuvable'], 404);
        }

        return Storage::disk('local')->download($version->file_path, $version->original_filename ?? 'rapport.pdf');
    }

    public function destroyVersion(Request $request, RapportBC $rapportBC, RapportBCVersion $version): JsonResponse
    {
        if (! $this->canPublish($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        if ($refus = $this->refusCircuit($request, $rapportBC, 'modifier')) {
            return $refus;
        }

        if ($version->file_path) {
            Storage::disk('local')->delete($version->file_path);
        }
        $version->delete();

        return response()->json($this->formatRapport($rapportBC->fresh()));
    }

    // ── Récapitulatif ─────────────────────────────────────────────────────────

    public function recap(Request $request, RapportBC $rapportBC): JsonResponse
    {
        if (! $this->canRead($request)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $rapportBC->loadMissing([
            'bonCommande:id,numero,client_id',
            'bonCommande.client:id,name',
            'createdBy:id,name',
            'versions.uploadedByUser:id,name',
            'taches.ordreMissionLigne:id,libelle,ordre_mission_id',
            'taches.assignedUser:id,name',
        ]);
        $rapportBC->taches->loadCount(['measures', 'testForms']);

        $allBcTaches = MissionTask::query()
            ->join('ordre_mission_lignes', 'ordre_mission_lignes.id', '=', 'mission_tasks.ordre_mission_ligne_id')
            ->join('ordres_mission', 'ordres_mission.id', '=', 'ordre_mission_lignes.ordre_mission_id')
            ->where('ordres_mission.bon_commande_id', $rapportBC->bon_commande_id)
            ->selectRaw('mission_tasks.statut, COUNT(*) as total')
            ->groupBy('mission_tasks.statut')
            ->pluck('total', 'statut')
            ->all();

        return response()->json([
            'rapport'     => $this->formatRapport($rapportBC),
            'bc_statuts'  => $allBcTaches,
            'taches'      => $rapportBC->taches->map(fn (MissionTask $t) => [
                'id'            => $t->id,
                'libelle'       => $t->ordreMissionLigne?->libelle,
                'statut'        => $t->statut,
                'assigned_user' => $t->assignedUser ? ['id' => $t->assignedUser->id, 'name' => $t->assignedUser->name] : null,
                'planned_date'  => $t->planned_date,
                'completed_at'  => $t->completed_at?->toIso8601String(),
                'created_at'    => $t->created_at?->toIso8601String(),
                'measurements_count' => (int) $t->measures_count + (int) $t->test_forms_count,
            ])->values(),
        ]);
    }
}
