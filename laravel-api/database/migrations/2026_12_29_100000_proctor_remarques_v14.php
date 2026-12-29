<?php

use App\Models\ProctorPv;
use App\Services\ProctorCalculService;
use App\Services\ProctorService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Essai Proctor, remarques V14 : valeurs corrigées saisies par l'utilisateur, et reprise des essais NF P 94-093
 * déjà saisis, dont la masse volumique sèche se calcule désormais sur la masse de sol sec du moule.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('proctor_pvs', function (Blueprint $table) {
            if (! Schema::hasColumn('proctor_pvs', 'masse_volumique_corrigee')) {
                $table->decimal('masse_volumique_corrigee', 8, 3)->nullable()->after('teneur_eau_optimale');
            }
            if (! Schema::hasColumn('proctor_pvs', 'teneur_eau_corrigee')) {
                $table->decimal('teneur_eau_corrigee', 8, 2)->nullable()->after('masse_volumique_corrigee');
            }
        });

        $calcul = app(ProctorCalculService::class);
        ProctorPv::withTrashed()->where('norme', 'nf_p94_093')->with('echantillons')->get()->each(function (ProctorPv $pv) use ($calcul) {
            foreach ($pv->echantillons as $e) {
                $c = $calcul->calculer($pv->norme, $e->mesures ?? []);
                $e->update(['masse_volumique_humide' => $c['masse_volumique_humide'], 'masse_volumique_seche' => $c['masse_volumique_seche'], 'teneur_eau' => $c['teneur_eau']]);
            }
            app(ProctorService::class)->recalculer($pv);
        });
    }

    public function down(): void
    {
        Schema::table('proctor_pvs', function (Blueprint $table) {
            $table->dropColumn(['masse_volumique_corrigee', 'teneur_eau_corrigee']);
        });
    }
};
