<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Remarques V8 : circuit du rapport (tâche Rapport → Référencement → assistante technique),
 * page de garde fusionnée, fenêtre Opérations et BLC regroupant plusieurs jalons.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rapport_bcs', function (Blueprint $table) {
            $table->foreignId('mission_task_id')->nullable()->after('ordre_mission_id')->constrained('mission_tasks')->nullOnDelete();
            $table->string('jalon_key', 80)->nullable()->after('jalon_article_id');
            $table->string('jalon_label')->nullable()->after('jalon_key');
            $table->index(['bon_commande_id', 'jalon_key'], 'rapport_bcs_bc_jalon_idx');
        });

        Schema::table('rapport_bc_versions', function (Blueprint $table) {
            // upload (dépôt libre), source (rapport joint par le responsable), final (page de garde + rapport)
            $table->string('kind', 20)->default('upload')->after('version_number');
        });

        Schema::table('bons_livraison_lignes', function (Blueprint $table) {
            $table->foreignId('rapport_bc_id')->nullable()->after('bon_commande_ligne_id')->constrained('rapport_bcs')->nullOnDelete();
            $table->string('jalon_key', 80)->nullable()->after('rapport_bc_id');
            $table->string('reference', 120)->nullable()->after('libelle');
            $table->string('unite', 20)->nullable()->after('quantite_livree');
            $table->decimal('montant_ht', 14, 2)->nullable()->after('unite');
        });
    }

    public function down(): void
    {
        Schema::table('bons_livraison_lignes', function (Blueprint $table) {
            $table->dropConstrainedForeignId('rapport_bc_id');
            $table->dropColumn(['jalon_key', 'reference', 'unite', 'montant_ht']);
        });
        Schema::table('rapport_bc_versions', function (Blueprint $table) {
            $table->dropColumn('kind');
        });
        Schema::table('rapport_bcs', function (Blueprint $table) {
            $table->dropIndex('rapport_bcs_bc_jalon_idx');
            $table->dropConstrainedForeignId('mission_task_id');
            $table->dropColumn(['jalon_key', 'jalon_label']);
        });
    }
};
