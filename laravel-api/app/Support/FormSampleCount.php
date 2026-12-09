<?php

namespace App\Support;

use Illuminate\Support\Str;

/**
 * Lecture du champ « Nombre d'échantillons » d'un formulaire d'essai (clé libre saisie dans le
 * catalogue : nombre_d_echantillons, nb_echantillons…), miroir de react-frontend/src/lib/taskSampleCount.ts.
 */
final class FormSampleCount
{
    public static function isSampleCountKey(string $key): bool
    {
        $normalized = trim((string) preg_replace('/[^a-z0-9]+/', '_', Str::lower(Str::ascii($key))), '_');

        return (bool) preg_match('/^(nombre|nb|nbre)_(d_)?(de_)?echantillons?$/', $normalized);
    }

    /** @param  array<string, mixed>|null  $answers */
    public static function fromAnswers(?array $answers): ?int
    {
        foreach ($answers ?? [] as $key => $value) {
            if (! is_string($key) || ! self::isSampleCountKey($key)) {
                continue;
            }
            $number = (float) str_replace(',', '.', (string) $value);
            if ($number >= 1) {
                return (int) floor($number);
            }
        }

        return null;
    }

    /**
     * Natures saisies dans le tableau « Nature d'échantillons » du formulaire (lignes
     * {numero_d_echantillon, nature}), dans l'ordre des numéros. Liste vide si absent.
     *
     * @param  array<string, mixed>|null  $answers
     * @return list<string>
     */
    public static function naturesFromAnswers(?array $answers): array
    {
        foreach ($answers ?? [] as $key => $value) {
            if (! is_string($key) || ! is_array($value) || ! str_contains(Str::lower(Str::ascii($key)), 'nature')) {
                continue;
            }
            $rows = [];
            foreach (array_values($value) as $index => $row) {
                if (is_string($row)) {
                    $rows[] = ['n' => $index + 1, 'nature' => trim($row)];
                    continue;
                }
                if (! is_array($row)) {
                    continue;
                }
                $nature = '';
                $number = $index + 1;
                foreach ($row as $col => $cell) {
                    $normalized = Str::lower(Str::ascii((string) $col));
                    if (str_contains($normalized, 'nature')) {
                        $nature = trim((string) $cell);
                    } elseif (str_contains($normalized, 'num') && is_numeric($cell)) {
                        $number = (int) $cell;
                    }
                }
                $rows[] = ['n' => $number, 'nature' => $nature];
            }
            if ($rows !== []) {
                usort($rows, fn (array $a, array $b) => $a['n'] <=> $b['n']);

                return array_map(fn (array $r) => $r['nature'], $rows);
            }
        }

        return [];
    }
}
