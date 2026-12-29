<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('bons_commande_lignes')) {
            Schema::table('bons_commande_lignes', function (Blueprint $table) {
                if (! Schema::hasColumn('bons_commande_lignes', 'date_debut_prevue')) {
                    $table->date('date_debut_prevue')->nullable()->after('montant_ht');
                }
                if (! Schema::hasColumn('bons_commande_lignes', 'date_fin_prevue')) {
                    $table->date('date_fin_prevue')->nullable();
                }
            });
        }

        if (! Schema::hasTable('bc_ligne_planning_affectations')) {
            Schema::create('bc_ligne_planning_affectations', function (Blueprint $table) {
                $table->id();
                // bons_commande_lignes n'est créée que par la migration du 2026-04-23 : sur une base
                // MySQL/MariaDB vierge, la contrainte est posée ensuite par
                // 2026_12_27_100000_repair_fresh_install_schema_gaps (SQLite ne vérifie pas la cible).
                if (Schema::hasTable('bons_commande_lignes') || Schema::getConnection()->getDriverName() === 'sqlite') {
                    $table->foreignId('bon_commande_ligne_id')->constrained('bons_commande_lignes')->cascadeOnDelete();
                } else {
                    $table->unsignedBigInteger('bon_commande_ligne_id');
                }
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->date('date_debut');
                $table->date('date_fin');
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['date_debut', 'date_fin']);
                $table->index('user_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('bc_ligne_planning_affectations');

        if (Schema::hasTable('bons_commande_lignes') && Schema::hasColumn('bons_commande_lignes', 'date_debut_prevue')) {
            Schema::table('bons_commande_lignes', function (Blueprint $table) {
                $table->dropColumn(['date_debut_prevue', 'date_fin_prevue']);
            });
        }
    }
};
