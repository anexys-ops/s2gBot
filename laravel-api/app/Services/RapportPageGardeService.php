<?php

namespace App\Services;

use App\Models\RapportBC;
use App\Models\RapportBCVersion;
use App\Support\AppBranding;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Process\Process;

/**
 * Page de garde d'un rapport de mission (type In situ ou Laboratoire) et document final :
 * page de garde + rapport joint par le responsable, fusionnés avec qpdf.
 */
class RapportPageGardeService
{
    /** PDF de la page de garde seule. */
    public function coverPdf(RapportBC $rapport, ?int $totalPages = null): string
    {
        $rapport->loadMissing([
            'bonCommande.client',
            'bonCommande.dossier.site',
            'ordreMission.client',
            'ordreMission.site',
            'chargeAffaires',
            'jalonArticle',
        ]);

        $html = view('pdf.rapport_page_garde', [
            'rapport' => $rapport,
            'totalPages' => $totalPages,
            'brandingLogoDataUri' => AppBranding::logoDataUriForPdf(),
        ])->render();

        $pdf = Pdf::loadHTML($html);
        $pdf->getDomPDF()->setPaper('A4', 'portrait');

        return $pdf->output();
    }

    public static function qpdfAvailable(): bool
    {
        static $available = null;
        if ($available === null) {
            $p = new Process(['qpdf', '--version']);
            try {
                $p->run();
                $available = $p->isSuccessful();
            } catch (\Throwable) {
                $available = false;
            }
        }

        return $available;
    }

    /**
     * Document final à la volée : page de garde (type actuellement choisi) + dernier rapport joint,
     * fusionnés en un seul PDF (remarque V9 n° 2 : téléchargement et impression).
     *
     * @return array{bytes: string, merged: bool, message: ?string}
     */
    public function finalPdf(RapportBC $rapport): array
    {
        $source = $rapport->versions()
            ->where('kind', RapportBCVersion::KIND_SOURCE)
            ->orderByDesc('version_number')
            ->first()
            ?? $rapport->versions()
                ->where(fn ($q) => $q->whereNull('kind')->orWhere('kind', '!=', RapportBCVersion::KIND_FINAL))
                ->whereNotNull('file_path')
                ->orderByDesc('version_number')
                ->first();

        $disk = Storage::disk('local');
        $sourcePath = $source?->file_path && $disk->exists($source->file_path) ? $disk->path($source->file_path) : null;
        $sourceIsPdf = $sourcePath && str_starts_with((string) file_get_contents($sourcePath, false, null, 0, 5), '%PDF');

        $sourcePages = ($sourceIsPdf && self::qpdfAvailable()) ? $this->pageCount($sourcePath) : null;
        $cover = $this->coverPdf($rapport, $sourcePages !== null ? $sourcePages + 1 : null);

        if ($sourceIsPdf && self::qpdfAvailable()) {
            $coverTmp = tempnam(sys_get_temp_dir(), 'pg').'.pdf';
            $out = tempnam(sys_get_temp_dir(), 'rf').'.pdf';
            file_put_contents($coverTmp, $cover);
            $p = new Process(['qpdf', '--empty', '--pages', $coverTmp, $sourcePath, '--', $out]);
            $p->setTimeout(120);
            $p->run();
            @unlink($coverTmp);
            // qpdf renvoie 3 pour de simples avertissements : le fichier est produit.
            if (in_array($p->getExitCode(), [0, 3], true) && is_file($out) && filesize($out) > 0) {
                $bytes = (string) file_get_contents($out);
                @unlink($out);

                return ['bytes' => $bytes, 'merged' => true, 'message' => null];
            }
            @unlink($out);

            return ['bytes' => $cover, 'merged' => false, 'message' => 'Fusion impossible avec le rapport joint : seule la page de garde a été générée.'];
        }

        return [
            'bytes' => $cover,
            'merged' => false,
            'message' => $source === null
                ? 'Aucun rapport joint : seule la page de garde a été générée.'
                : ($sourceIsPdf
                    ? 'Fusion indisponible sur ce serveur : seule la page de garde a été générée.'
                    : 'Le rapport joint n’est pas un PDF : seule la page de garde a été générée.'),
        ];
    }

    /**
     * Génère et conserve la version finale : page de garde + rapport source.
     *
     * @return array{version: RapportBCVersion, merged: bool, message: ?string}
     */
    public function buildFinal(RapportBC $rapport, ?int $userId): array
    {
        $result = $this->finalPdf($rapport);

        $disk = Storage::disk('local');
        $dir = "rapport-bc/{$rapport->id}";
        $disk->makeDirectory($dir);
        $finalRel = $dir.'/final-'.now()->format('YmdHis').'.pdf';
        $disk->put($finalRel, $result['bytes']);

        $last = $rapport->versions()->orderByDesc('version_number')->first();
        $absolute = $disk->path($finalRel);

        $version = RapportBCVersion::query()->create([
            'rapport_bc_id' => $rapport->id,
            'version_number' => ($last?->version_number ?? 0) + 1,
            'kind' => RapportBCVersion::KIND_FINAL,
            'file_path' => $finalRel,
            'original_filename' => $this->finalFilename($rapport),
            'file_hash' => md5_file($absolute) ?: null,
            'file_size' => filesize($absolute) ?: null,
            'uploaded_by' => $userId,
            'upload_notes' => $result['merged'] ? 'Page de garde + rapport joint' : 'Page de garde',
            'created_at' => now(),
        ]);

        return ['version' => $version, 'merged' => $result['merged'], 'message' => $result['message']];
    }

    public function finalFilename(RapportBC $rapport): string
    {
        return 'Rapport-'.preg_replace('/[^A-Za-z0-9._-]+/', '-', (string) ($rapport->reference_rapport ?: $rapport->numero)).'.pdf';
    }

    private function pageCount(string $path): ?int
    {
        $p = new Process(['qpdf', '--show-npages', $path]);
        $p->run();
        $n = (int) trim($p->getOutput());

        return $n > 0 ? $n : null;
    }
}
