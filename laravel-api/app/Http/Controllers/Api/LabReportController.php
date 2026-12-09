<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\LabReport;
use App\Support\ClientPortalAccess;
use App\Models\LabReportSection;
use App\Models\MissionTask;
use App\Models\Sample;
use App\Models\Sequence;
use App\Services\MissionTaskClosureService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class LabReportController extends Controller
{
    public function __construct(private readonly MissionTaskClosureService $taskClosure) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $query = LabReport::with([
            'sections',
            'technician:id,name,email',
            'dossier:id,reference,titre',
        ]);

        ClientPortalAccess::applyLabReportScope($query, $user);

        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }

        if ($bcId = $request->query('bc_id')) {
            $query->where('bc_id', $bcId);
        }

        if ($dossierId = $request->query('dossier_id')) {
            $query->where('dossier_id', $dossierId);
        }

        // Filtres et tri communs des listes (recherche, période de création, sens).
        if ($search = trim((string) $request->query('search', ''))) {
            $like = '%'.$search.'%';
            $query->where(fn ($q) => $q->where('number', 'like', $like)->orWhere('title', 'like', $like)
                ->orWhereHas('bc', fn ($b) => $b->where('numero', 'like', $like))
                ->orWhereHas('client', fn ($c) => $c->where('name', 'like', $like)));
        }
        if ($from = $request->query('created_from')) {
            $query->whereDate('created_at', '>=', $from);
        }
        if ($to = $request->query('created_to')) {
            $query->whereDate('created_at', '<=', $to);
        }
        $direction = $request->query('direction') === 'asc' ? 'asc' : 'desc';
        $sort = match ($request->query('sort')) {
            'numero' => 'number',
            'statut' => 'status',
            default => 'created_at',
        };
        $query->with(['bc:id,numero', 'client:id,name']);

        $reports = $query->orderBy($sort, $direction)->orderBy('id', $direction)
            ->paginate(min(100, max(1, (int) $request->query('per_page', 25))));

        return response()->json($reports);
    }

    public function store(Request $request): JsonResponse
    {
        if (ClientPortalAccess::isPortalUser($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $validated = $request->validate([
            'title'         => 'required|string|max:255',
            'bc_id'         => 'nullable|exists:bons_commande,id',
            'dossier_id'    => 'nullable|exists:dossiers,id',
            'client_id'     => 'nullable|exists:clients,id',
            'site_id'       => 'nullable|exists:sites,id',
            'technician_id' => 'nullable|exists:users,id',
            'conclusion'    => 'nullable|string',
            'notes_internes' => 'nullable|string',
            'sections'      => 'sometimes|array',
            'sections.*.essai_article_id' => 'nullable|exists:ref_articles,id',
            'sections.*.sample_id'        => 'nullable|exists:samples,id',
            'sections.*.technician_id'    => 'nullable|exists:users,id',
            'sections.*.equipment_id'     => 'nullable|exists:equipments,id',
            'sections.*.ordre'            => 'nullable|integer|min:0',
            'sections.*.performed_at'     => 'nullable|date',
            'sections.*.temperature_c'    => 'nullable|numeric',
            'sections.*.humidity_pct'     => 'nullable|numeric|between:0,100',
            'sections.*.data'             => 'nullable|array',
            'sections.*.conformity'       => 'nullable|string|max:64',
            'sections.*.conclusion'       => 'nullable|string',
        ]);

        $user   = $request->user();
        $number = Sequence::next('RPT');

        $report = LabReport::create(array_merge(
            collect($validated)->except('sections')->toArray(),
            [
                'number'       => $number,
                'status'       => 'brouillon',
                'agency_id'    => $user->agency_id,
                'technician_id' => $validated['technician_id'] ?? $user->id,
            ]
        ));

        foreach ($validated['sections'] ?? [] as $index => $sectionData) {
            $report->sections()->create(array_merge($sectionData, [
                'ordre' => $sectionData['ordre'] ?? $index,
            ]));
        }

        return response()->json(
            $report->load(['sections.essaiArticle', 'sections.sample', 'technician:id,name,email']),
            201
        );
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $report = LabReport::with([
            'sections.essaiArticle',
            'sections.sample',
            'sections.technician:id,name,email',
            'technician:id,name,email',
            'validator:id,name,email',
            'agency',
            'dossier:id,reference,titre',
            'bc:id,numero',
            'client:id,name',
        ])->findOrFail($id);

        if (! ClientPortalAccess::userMayAccessLabReport($request->user(), $report)) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        return response()->json($report);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        if (ClientPortalAccess::isPortalUser($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $report = LabReport::findOrFail($id);
        $this->assertEditable($report);

        $validated = $request->validate([
            'title'          => 'sometimes|string|max:255',
            'bc_id'          => 'nullable|exists:bons_commande,id',
            'dossier_id'     => 'nullable|exists:dossiers,id',
            'client_id'      => 'nullable|exists:clients,id',
            'site_id'        => 'nullable|exists:sites,id',
            'technician_id'  => 'nullable|exists:users,id',
            'validator_id'   => 'nullable|exists:users,id',
            'conclusion'     => 'nullable|string',
            'notes_internes' => 'nullable|string',
        ]);

        $report->update($validated);

        return response()->json($report->load(['sections', 'technician:id,name,email', 'validator:id,name,email']));
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        if (ClientPortalAccess::isPortalUser($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $report = LabReport::findOrFail($id);

        if ($report->status !== 'brouillon') {
            return response()->json(['message' => 'Seuls les rapports en brouillon peuvent être supprimés.'], 422);
        }

        $report->delete();

        return response()->json(null, 204);
    }

    public function transition(Request $request, int $id): JsonResponse
    {
        if (ClientPortalAccess::isPortalUser($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $report = LabReport::findOrFail($id);

        $validated = $request->validate([
            'status' => 'required|string|in:'.implode(',', LabReport::STATUSES),
        ]);

        $newStatus   = $validated['status'];
        $allowed     = LabReport::TRANSITIONS[$report->status] ?? [];

        if (! in_array($newStatus, $allowed, true)) {
            return response()->json([
                'message'      => 'Transition de statut non autorisée.',
                'current'      => $report->status,
                'requested'    => $newStatus,
                'allowed_next' => $allowed,
            ], 422);
        }

        // Soumettre : tout le personnel labo ; valider, renvoyer, signer, émettre : responsable / admin.
        if ($newStatus !== 'en_validation' && ! $request->user()->canValidateStatus()) {
            return response()->json(['message' => 'Seuls le responsable et l\'administrateur peuvent valider, renvoyer, signer ou émettre un rapport.'], 403);
        }
        if ($newStatus === 'en_validation' && ! $report->sections()->exists()) {
            return response()->json(['message' => 'Ajoutez au moins un essai au rapport avant de le soumettre.'], 422);
        }

        $update = ['status' => $newStatus];

        if ($newStatus === 'signe') {
            $update['signed_at']   = now();
            $update['validator_id'] = $request->user()->id;
        }

        if ($newStatus === 'emis') {
            $update['emitted_at'] = now();
        }

        $report->update($update);

        if ($newStatus === 'valide' && $report->bc_id) {
            $sampleIds = LabReportSection::query()->where('report_id', $report->id)
                ->whereNotNull('sample_id')->pluck('sample_id');
            $taskIds = Sample::query()->whereIn('id', $sampleIds)
                ->whereHas('bonCommandeLigne', fn ($query) => $query->where('bon_commande_id', $report->bc_id))
                ->whereNotNull('task_id')->distinct()->pluck('task_id');
            MissionTask::query()->whereIn('id', $taskIds)->each(function (MissionTask $task) use ($sampleIds, $request) {
                if (! $task->reception_generated_at
                    && ! Sample::query()->where('task_id', $task->id)->whereNotIn('id', $sampleIds)->exists()) {
                    $this->taskClosure->validate($task, $request->user()?->id);
                }
            });
        }

        return response()->json($report->fresh());
    }

    /** Un rapport n'est modifiable qu'en brouillon ou en validation (avant validation). */
    private function assertEditable(LabReport $report): void
    {
        abort_unless(
            in_array($report->status, ['brouillon', 'en_validation'], true),
            422,
            'Rapport validé : il n\'est plus modifiable.',
        );
    }

    public function addSection(Request $request, int $id): JsonResponse
    {
        if (ClientPortalAccess::isPortalUser($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }

        $report = LabReport::findOrFail($id);
        $this->assertEditable($report);

        $validated = $request->validate([
            'essai_article_id' => 'nullable|exists:ref_articles,id',
            'sample_id'        => 'nullable|exists:samples,id',
            'technician_id'    => 'nullable|exists:users,id',
            'equipment_id'     => 'nullable|exists:equipments,id',
            'ordre'            => 'nullable|integer|min:0',
            'performed_at'     => 'nullable|date',
            'temperature_c'    => 'nullable|numeric',
            'humidity_pct'     => 'nullable|numeric|between:0,100',
            'data'             => 'nullable|array',
            'conformity'       => 'nullable|string|max:64',
            'conclusion'       => 'nullable|string',
        ]);

        if (! isset($validated['ordre'])) {
            $validated['ordre'] = $report->sections()->max('ordre') + 1;
        }

        $section = $report->sections()->create(array_merge(
            $validated,
            ['report_id' => $report->id]
        ));

        return response()->json($section->load(['essaiArticle', 'sample', 'technician:id,name,email']), 201);
    }

    public function updateSection(Request $request, int $id, int $sectionId): JsonResponse
    {
        if (ClientPortalAccess::isPortalUser($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $report  = LabReport::findOrFail($id);
        $this->assertEditable($report);
        $section = LabReportSection::where('report_id', $report->id)->findOrFail($sectionId);

        $validated = $request->validate([
            'essai_article_id' => 'nullable|exists:ref_articles,id',
            'sample_id'     => 'nullable|exists:samples,id',
            'technician_id' => 'nullable|exists:users,id',
            'equipment_id'  => 'nullable|exists:equipments,id',
            'performed_at'  => 'nullable|date',
            'temperature_c' => 'nullable|numeric',
            'humidity_pct'  => 'nullable|numeric|between:0,100',
            'data'          => 'nullable|array',
            'conformity'    => 'nullable|string|max:64',
            'conclusion'    => 'nullable|string',
            'ordre'         => 'nullable|integer|min:0',
        ]);

        $section->update($validated);

        return response()->json($section->load(['essaiArticle', 'sample', 'technician:id,name,email']));
    }

    public function removeSection(Request $request, int $id, int $sectionId): JsonResponse
    {
        if (ClientPortalAccess::isPortalUser($request->user())) {
            return response()->json(['message' => 'Non autorisé'], 403);
        }
        $report  = LabReport::findOrFail($id);
        $this->assertEditable($report);
        $section = LabReportSection::where('report_id', $report->id)->findOrFail($sectionId);

        $section->delete();

        return response()->json(null, 204);
    }
}
