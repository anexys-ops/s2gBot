<?php

namespace App\Support;

/**
 * Montant en toutes lettres (français) — usage PDF devis.
 * Ex. 7 068,00 → « Sept mille soixante-huit DIRHAMS » ; 1 250,50 → « … DIRHAMS et cinquante centimes ».
 */
class FrenchAmountInWords
{
    private const UNITS = [
        0 => 'zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
        'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf',
    ];

    private const TENS = [2 => 'vingt', 3 => 'trente', 4 => 'quarante', 5 => 'cinquante', 6 => 'soixante'];

    public static function format(float $amount, string $currencyLabel = 'DIRHAMS'): string
    {
        $cents = (int) round(abs($amount) * 100);
        $int = intdiv($cents, 100);
        $dec = $cents % 100;

        $words = ($amount < 0 ? 'moins ' : '').self::intToWords($int).' '.strtoupper($currencyLabel);
        if ($dec > 0) {
            $words .= ' et '.self::intToWords($dec).' centime'.($dec > 1 ? 's' : '');
        }

        return ucfirst(trim($words));
    }

    /** Nombre entier positif en toutes lettres (orthographe traditionnelle). */
    public static function intToWords(int $n): string
    {
        if ($n < 0) {
            return 'moins '.self::intToWords(-$n);
        }
        if ($n < 20) {
            return self::UNITS[$n];
        }
        if ($n < 100) {
            return self::tens($n);
        }
        if ($n < 1000) {
            $hundreds = intdiv($n, 100);
            $rest = $n % 100;
            $head = $hundreds === 1 ? 'cent' : self::UNITS[$hundreds].' cent'.($rest === 0 ? 's' : '');

            return $head.($rest > 0 ? ' '.self::intToWords($rest) : '');
        }
        if ($n < 1000000) {
            $thousands = intdiv($n, 1000);
            $rest = $n % 1000;
            // « mille » est invariable ; « cent » ne prend pas de s devant « mille » (deux cent mille).
            $head = $thousands === 1 ? 'mille' : self::withoutPluralCent(self::intToWords($thousands)).' mille';

            return $head.($rest > 0 ? ' '.self::intToWords($rest) : '');
        }
        if ($n < 1000000000) {
            $millions = intdiv($n, 1000000);
            $rest = $n % 1000000;

            return self::intToWords($millions).' million'.($millions > 1 ? 's' : '')
                .($rest > 0 ? ' '.self::intToWords($rest) : '');
        }

        $billions = intdiv($n, 1000000000);
        $rest = $n % 1000000000;

        return self::intToWords($billions).' milliard'.($billions > 1 ? 's' : '')
            .($rest > 0 ? ' '.self::intToWords($rest) : '');
    }

    /** 20 à 99. */
    private static function tens(int $n): string
    {
        $tens = intdiv($n, 10);
        $unit = $n % 10;

        if ($tens <= 6) {
            $word = self::TENS[$tens];
            if ($unit === 0) {
                return $word;
            }

            return $word.($unit === 1 ? ' et un' : '-'.self::UNITS[$unit]);
        }
        if ($tens === 7) {
            // 70 à 79 : soixante-dix, soixante et onze, soixante-douze…
            return $unit === 1 ? 'soixante et onze' : 'soixante-'.self::UNITS[10 + $unit];
        }
        if ($tens === 8) {
            return $unit === 0 ? 'quatre-vingts' : 'quatre-vingt-'.self::UNITS[$unit];
        }

        // 90 à 99 : quatre-vingt-dix, quatre-vingt-onze…
        return 'quatre-vingt-'.self::UNITS[10 + $unit];
    }

    private static function withoutPluralCent(string $words): string
    {
        return preg_replace('/(cent|vingt)s$/', '$1', $words) ?? $words;
    }
}
