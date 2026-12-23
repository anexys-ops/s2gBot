<?php

namespace App\Services;

use App\Models\BetonPv;

/**
 * Formules du cahier des charges « Contrôle de béton » (reprises telles quelles de PROLAB, π = 3,1416).
 * Unités attendues : dimensions en mm, masse en kg, charge en kN.
 */
class BetonCalculService
{
    private const PI = 3.1416;

    /**
     * @param  array<string, float|int|string|null>  $m  mesures saisies (d1…d6, h1…h3, masse, charge)
     * @return array{moyen_diametre: ?float, moyen_hauteur: ?float, masse_volumique: ?int, resistance: ?float}
     */
    public function calculer(string $typeEssai, array $m): array
    {
        $v = fn (string $k): float => (float) ($m[$k] ?? 0);
        $out = ['moyen_diametre' => null, 'moyen_hauteur' => null, 'masse_volumique' => null, 'resistance' => null];

        if ($typeEssai === BetonPv::TYPE_FENDAGE) {
            // fct = Arrondi((2 × Charge) / (π × d1 × h1) / 0,05) × 0,05
            if ($v('charge') != 0.0 && $v('d1') != 0.0 && $v('h1') != 0.0) {
                $out['resistance'] = round(round((2 * $v('charge')) / (self::PI * $v('d1') * $v('h1')) / 0.05) * 0.05, 2);
            }

            return $out;
        }

        if ($typeEssai === BetonPv::TYPE_FLEXION) {
            // fct = (Charge × h1) / (d1 × d2²)
            if ($v('charge') != 0.0 && $v('d1') != 0.0 && $v('d2') != 0.0) {
                $out['resistance'] = round(($v('charge') * $v('h1')) / ($v('d1') * $v('d2') * $v('d2')), 2);
            }

            return $out;
        }

        // Compression et convenance.
        $moyD = $v('d2') != 0.0
            ? ($v('d1') + $v('d2') + $v('d3') + $v('d4') + $v('d5') + $v('d6')) / 6
            : $v('d1');
        // Hauteur moyenne : (h1 + h2 + h3) / 3 si h2 et h3 sont renseignées, sinon h1 seule.
        $moyH = $v('h2') != 0.0 && $v('h3') != 0.0 ? ($v('h1') + $v('h2') + $v('h3')) / 3 : $v('h1');
        $out['moyen_diametre'] = $moyD != 0.0 ? round($moyD, 2) : null;
        $out['moyen_hauteur'] = $moyH != 0.0 ? round($moyH, 2) : null;

        if ($moyD != 0.0 && $moyH != 0.0 && $v('masse') != 0.0) {
            $val = ($v('masse') / (self::PI * (($moyD * $moyD) / 4) * $moyH)) * 1000000000;
            $out['masse_volumique'] = (int) round($val / 10) * 10;
        }
        if ($moyD != 0.0 && $v('charge') != 0.0) {
            $out['resistance'] = round(($v('charge') / (self::PI * (($moyD * $moyD) / 4))) * 1000, 2);
        }

        return $out;
    }
}
