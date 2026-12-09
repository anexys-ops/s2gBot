<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Remarques V6 (retours client) :
 *  - groupe d'articles (ID, PR, CB…) sur le catalogue, importé depuis le fichier client ;
 *  - Réf. labo par groupe et par année (compteur indépendant) sur les tâches labo ;
 *  - natures des échantillons saisies par le technicien (une étiquette par échantillon).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('ref_articles', 'groupe_code')) {
            Schema::table('ref_articles', function (Blueprint $table) {
                $table->string('groupe_code', 16)->nullable()->after('famille_label');
                $table->string('groupe_libelle', 120)->nullable()->after('groupe_code');
                $table->index('groupe_code');
            });
        }

        if (! Schema::hasColumn('mission_tasks', 'lab_reference')) {
            Schema::table('mission_tasks', function (Blueprint $table) {
                // Partagée par les tâches labo d'un même jalon : index simple, pas d'unicité.
                $table->string('lab_reference', 40)->nullable()->index();
                $table->json('sample_natures')->nullable();
            });
        }

        if (! Schema::hasTable('lab_reference_counters')) {
            Schema::create('lab_reference_counters', function (Blueprint $table) {
                $table->id();
                $table->string('group_code', 16);
                $table->unsignedSmallInteger('year');
                $table->unsignedInteger('last_value')->default(0);
                $table->timestamps();
                $table->unique(['group_code', 'year']);
            });
        }

        $path = database_path('data/article_groupes_s2g.json');
        if (is_file($path)) {
            foreach (json_decode((string) file_get_contents($path), true) ?: [] as $row) {
                if (empty($row['code']) || empty($row['code_groupe'])) {
                    continue;
                }
                DB::table('ref_articles')
                    ->where('code', $row['code'])
                    ->whereNull('groupe_code')
                    ->update([
                        'groupe_code' => strtoupper($row['code_groupe']),
                        'groupe_libelle' => $row['groupe'] ?: null,
                    ]);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('lab_reference_counters');
        if (Schema::hasColumn('mission_tasks', 'lab_reference')) {
            Schema::table('mission_tasks', function (Blueprint $table) {
                $table->dropIndex(['lab_reference']);
                $table->dropColumn(['lab_reference', 'sample_natures']);
            });
        }
        if (Schema::hasColumn('ref_articles', 'groupe_code')) {
            Schema::table('ref_articles', function (Blueprint $table) {
                $table->dropIndex(['groupe_code']);
                $table->dropColumn(['groupe_code', 'groupe_libelle']);
            });
        }
    }
};
