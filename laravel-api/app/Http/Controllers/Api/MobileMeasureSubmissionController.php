<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\MobileDossierPhoto;
use App\Models\MobileMeasureSubmission;
use App\Models\ModuleSetting;
use App\Models\Order;
use App\Models\Site;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Consultation dans le back office des mesures saisies sur l'application mobile
 * (formulaires de mesure par commande ou chantier, table mobile_measure_submissions).
 */
class MobileMeasureSubmissionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $q = MobileMeasureSubmission::query()->with('user:id,name')->orderByDesc('submitted_at')->orderByDesc('id');

        if ($kind = $request->query('kind')) {
            $q->where('dossier_kind', $kind);
        }
        if ($dossierId = $request->query('dossier_id')) {
            $q->where('dossier_id', (int) $dossierId);
        }
        if ($userId = $request->query('user_id')) {
            $q->where('user_id', (int) $userId);
        }
        if ($from = $request->query('from')) {
            $q->whereDate('submitted_at', '>=', $from);
        }
        if ($to = $request->query('to')) {
            $q->whereDate('submitted_at', '<=', $to);
        }

        $page = $q->paginate(min(100, max(1, (int) $request->query('per_page', 25))));

        $templates = collect(ModuleSetting::query()->where('module_key', 'mobile_labo_terrain')->first()?->settings['measure_form_templates'] ?? [])
            ->filter(fn ($t) => is_array($t) && isset($t['id']))
            ->keyBy(fn ($t) => (int) $t['id']);

        $items = collect($page->items());
        $orders = Order::query()->with('client:id,name', 'site:id,name')
            ->whereIn('id', $items->where('dossier_kind', 'order')->pluck('dossier_id')->unique())->get()->keyBy('id');
        $sites = Site::query()->with('client:id,name')
            ->whereIn('id', $items->where('dossier_kind', 'site')->pluck('dossier_id')->unique())->get()->keyBy('id');
        $photoCounts = MobileDossierPhoto::query()
            ->selectRaw('dossier_kind, dossier_id, count(*) as c')
            ->whereIn('dossier_id', $items->pluck('dossier_id')->unique())
            ->groupBy('dossier_kind', 'dossier_id')->get()
            ->mapWithKeys(fn ($r) => [$r->dossier_kind.':'.$r->dossier_id => (int) $r->c]);

        $data = $items->map(function (MobileMeasureSubmission $s) use ($templates, $orders, $sites, $photoCounts) {
            $template = $templates->get((int) $s->form_template_id);
            $fields = collect($template['fields'] ?? [])->sortBy('order')->values();
            $values = is_array($s->values) ? $s->values : [];
            $rows = $fields->map(fn ($f) => [
                'key' => $f['key'] ?? '',
                'label' => $f['label'] ?? ($f['key'] ?? ''),
                'unit' => $f['unit'] ?? null,
                'value' => $values[$f['key'] ?? ''] ?? null,
            ])->all();
            foreach ($values as $key => $value) {
                if (! $fields->contains(fn ($f) => ($f['key'] ?? null) === $key)) {
                    $rows[] = ['key' => $key, 'label' => $key, 'unit' => null, 'value' => $value];
                }
            }

            if ($s->dossier_kind === 'order') {
                $order = $orders->get($s->dossier_id);
                $dossier = $order ? trim(($order->reference ?? 'Commande #'.$order->id).' — '.($order->client?->name ?? '').($order->site ? ' · '.$order->site->name : ''), ' —') : 'Commande #'.$s->dossier_id;
            } else {
                $site = $sites->get($s->dossier_id);
                $dossier = $site ? trim(($site->name ?? 'Chantier #'.$site->id).' — '.($site->client?->name ?? ''), ' —') : 'Chantier #'.$s->dossier_id;
            }

            return [
                'id' => $s->id,
                'dossier_kind' => $s->dossier_kind,
                'dossier_id' => $s->dossier_id,
                'dossier_label' => $dossier,
                'form_template_id' => $s->form_template_id,
                'form_name' => $template['name'] ?? 'Formulaire #'.$s->form_template_id,
                'submitted_at' => ($s->submitted_at ?? $s->created_at)?->toIso8601String(),
                'user' => $s->user ? ['id' => $s->user->id, 'name' => $s->user->name] : null,
                'values' => $rows,
                'photos_count' => $photoCounts[$s->dossier_kind.':'.$s->dossier_id] ?? 0,
            ];
        });

        return response()->json([
            'data' => $data,
            'current_page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'total' => $page->total(),
        ]);
    }
}
