<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Circuit des rapports béton paramétrable : les codes de statut ne sont plus limités à deux caractères. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('beton_pv_commentaires', fn (Blueprint $table) => $table->string('statut', 20)->default('01')->change());
        Schema::table('beton_rapport_historiques', function (Blueprint $table) {
            $table->string('de', 20)->nullable()->change();
            $table->string('vers', 20)->nullable()->change();
        });

        // Les personnes déjà affectées aux étapes 01, 10 et 20 sont reprises dans le circuit paramétrable.
        $ancien = DB::table('module_settings')->where('module_key', 'beton_circuit')->value('settings');
        $ancien = $ancien ? json_decode($ancien, true) : null;
        if (is_array($ancien) && ! DB::table('module_settings')->where('module_key', 'circuit_beton')->exists()) {
            $statuts = array_map(function (array $st) use ($ancien) {
                $ids = array_values(array_filter(array_map('intval', (array) ($ancien[$st['code']] ?? [])),
                    fn ($id) => DB::table('users')->where('id', $id)->exists()));

                return $st + ['utilisateurs_traitement' => $ids];
            }, (new \App\Services\CircuitService)->defauts('beton'));
            if (collect($statuts)->contains(fn ($st) => $st['utilisateurs_traitement'] !== [])) {
                DB::table('module_settings')->insert(['module_key' => 'circuit_beton', 'settings' => json_encode(['statuts' => $statuts]), 'created_at' => now(), 'updated_at' => now()]);
            }
        }
    }

    public function down(): void {}
};
