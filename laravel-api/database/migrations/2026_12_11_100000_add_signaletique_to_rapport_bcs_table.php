<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Rapport de mission : signalétique (OM, jalon, PV, réf. labo, chargé d'affaires, page de garde)
 * et référence rapport générée « CENTRE-INITIALES/SEQGROUPE/AA » (ex. MO-FH/61ID/26).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rapport_bcs', function (Blueprint $table) {
            $table->foreignId('ordre_mission_id')->nullable()->after('bon_commande_id')->constrained('ordres_mission')->nullOnDelete();
            $table->unsignedBigInteger('jalon_article_id')->nullable()->after('ordre_mission_id');
            $table->string('numero_pv', 80)->nullable()->after('titre');
            $table->string('reference_labo', 80)->nullable()->after('numero_pv');
            $table->foreignId('charge_affaires_id')->nullable()->after('reference_labo')->constrained('users')->nullOnDelete();
            $table->string('page_garde_type', 30)->nullable()->after('charge_affaires_id');
            $table->string('reference_rapport', 80)->nullable()->after('page_garde_type');
            $table->string('ref_centre_code', 20)->nullable()->after('reference_rapport');
            $table->string('ref_initiales', 10)->nullable()->after('ref_centre_code');
            $table->string('ref_groupe_code', 20)->nullable()->after('ref_initiales');
            $table->unsignedInteger('ref_sequence')->nullable()->after('ref_groupe_code');
            $table->unsignedSmallInteger('ref_year')->nullable()->after('ref_sequence');
            $table->index(['ref_groupe_code', 'ref_year'], 'rapport_bcs_ref_groupe_year_idx');
        });
    }

    public function down(): void
    {
        Schema::table('rapport_bcs', function (Blueprint $table) {
            $table->dropIndex('rapport_bcs_ref_groupe_year_idx');
            $table->dropConstrainedForeignId('ordre_mission_id');
            $table->dropConstrainedForeignId('charge_affaires_id');
            $table->dropColumn([
                'jalon_article_id', 'numero_pv', 'reference_labo', 'page_garde_type', 'reference_rapport',
                'ref_centre_code', 'ref_initiales', 'ref_groupe_code', 'ref_sequence', 'ref_year',
            ]);
        });
    }
};
