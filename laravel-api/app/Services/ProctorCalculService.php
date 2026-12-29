<?php

namespace App\Services;

/**
 * Formules de l'essai Proctor, reprises des cahiers des charges du laboratoire.
 * Masses en g, volumes en cm³ : les masses volumiques sortent en Mg/m³ (= g/cm³). Teneur en eau en %.
 */
class ProctorCalculService
{
    /** Pesées saisies pour chaque échantillon, selon la norme. */
    public const MESURES = [
        'nf_p94_093' => ['pourcentage_eau', 'masse_totale_humide', 'masse_moule', 'volume_moule', 'masse_tare', 'masse_humide_tare', 'masse_seche_tare'],
        'en_13286_2' => ['masse_eau_ajoutee', 'masse_moule', 'volume_moule', 'masse_totale_humide', 'masse_contenant', 'masse_contenant_humide', 'masse_contenant_seche', 'seconde_pesee'],
    ];

    /**
     * @param  array<string, mixed>  $m  pesées saisies
     * @return array<string, float|null>
     */
    public function calculer(string $norme, array $m): array
    {
        $v = fn (string $k): float => (float) str_replace(',', '.', (string) ($m[$k] ?? 0));
        $out = ['masse_sol_humide' => null, 'masse_sol_sec' => null, 'masse_sol_sec_teneur' => null, 'masse_eau' => null, 'masse_volumique_humide' => null, 'masse_volumique_seche' => null, 'teneur_eau' => null];

        if ($norme === 'en_13286_2') {
            // M'3 = seconde pesée − contenant ; eau = (M'1+M'2) − (M'3+M'2) ; w = 100 × eau / M'3
            if ($v('seconde_pesee') != 0.0 && $v('masse_contenant') != 0.0) {
                $out['masse_sol_sec'] = $v('seconde_pesee') - $v('masse_contenant');
            }
            if ($v('masse_contenant_humide') != 0.0 && $out['masse_sol_sec'] && $v('masse_contenant') != 0.0) {
                $out['masse_eau'] = $v('masse_contenant_humide') - ($out['masse_sol_sec'] + $v('masse_contenant'));
            }
            if ($out['masse_eau'] && $out['masse_sol_sec']) {
                $out['teneur_eau'] = 100 * $out['masse_eau'] / $out['masse_sol_sec'];
            }
            // ρ apparente = (masse totale humide − moule) / volume ; ρd = 100 ρ / (100 + w)
            if ($v('masse_moule') != 0.0 && $v('masse_totale_humide') != 0.0 && $v('volume_moule') != 0.0) {
                $out['masse_sol_humide'] = $v('masse_totale_humide') - $v('masse_moule');
                $out['masse_volumique_humide'] = $out['masse_sol_humide'] / $v('volume_moule');
            }
            if ($out['masse_volumique_humide'] && $out['teneur_eau']) {
                $out['masse_volumique_seche'] = 100 * $out['masse_volumique_humide'] / (100 + $out['teneur_eau']);
            }

            return $this->arrondir($out);
        }

        // NF P 94-093 — deux masses de sol sec : celle de la prise de teneur en eau (pesée à la tare),
        // et celle du moule Proctor, déduite du sol humide et de la teneur en eau.
        if ($v('masse_totale_humide') != 0.0 && $v('masse_moule') != 0.0) {
            $out['masse_sol_humide'] = $v('masse_totale_humide') - $v('masse_moule');
        }
        if ($v('masse_humide_tare') != 0.0 && $v('masse_seche_tare') != 0.0) {
            $out['masse_eau'] = $v('masse_humide_tare') - $v('masse_seche_tare');
        }
        if ($v('masse_tare') != 0.0 && $v('masse_seche_tare') != 0.0) {
            $out['masse_sol_sec_teneur'] = $v('masse_seche_tare') - $v('masse_tare');
        }
        if ($out['masse_eau'] && $out['masse_sol_sec_teneur']) {
            $out['teneur_eau'] = $out['masse_eau'] / $out['masse_sol_sec_teneur'] * 100;
        }
        if ($out['masse_sol_humide'] && $out['teneur_eau']) {
            $out['masse_sol_sec'] = $out['masse_sol_humide'] / (1 + $out['teneur_eau'] / 100);
        }
        if ($v('volume_moule') != 0.0 && $out['masse_sol_humide']) {
            $out['masse_volumique_humide'] = $out['masse_sol_humide'] / $v('volume_moule');
        }
        if ($v('volume_moule') != 0.0 && $out['masse_sol_sec']) {
            $out['masse_volumique_seche'] = $out['masse_sol_sec'] / $v('volume_moule');
        }

        return $this->arrondir($out);
    }

    /** Masse volumique sèche sur la courbe de saturation Sr (%) : ρd = Sr × ρs / (Sr + w × ρs), avec ρw = 1. */
    public function saturation(float $w, float $sr, float $ps = 2.65): float
    {
        return round(($sr * $ps) / ($sr + $w * $ps), 3);
    }

    /**
     * Optimum Proctor : le sommet de la courbe, c'est-à-dire le premier échantillon (par teneur en eau croissante)
     * après lequel la masse volumique sèche redescend ; à défaut, la plus forte valeur.
     *
     * @param  array<int, array{w: float, pd: float}>  $points
     * @return array{w: float, pd: float}|null
     */
    public function optimum(array $points): ?array
    {
        usort($points, fn ($a, $b) => $a['w'] <=> $b['w']);
        $n = count($points);
        if ($n === 0) {
            return null;
        }
        for ($i = 0; $i < $n - 1; $i++) {
            if (round($points[$i + 1]['pd'], 2) < round($points[$i]['pd'], 2) && ($i === 0 || round($points[$i]['pd'], 2) >= round($points[$i - 1]['pd'], 2))) {
                return $points[$i];
            }
        }

        return collect($points)->sortByDesc('pd')->first();
    }

    /** @param  array<string, float|null>  $out */
    private function arrondir(array $out): array
    {
        foreach ($out as $k => $val) {
            if ($val !== null) {
                $out[$k] = round($val, in_array($k, ['masse_volumique_humide', 'masse_volumique_seche'], true) ? 3 : 2);
            }
        }

        return $out;
    }
}
