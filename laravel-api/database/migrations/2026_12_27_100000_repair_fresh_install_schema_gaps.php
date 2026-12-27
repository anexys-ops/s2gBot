<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * Rattrapage des écarts de schéma laissés par trois migrations qui ne se rejouaient pas
 * sur une base MySQL/MariaDB vierge (clés étrangères et index jamais posés).
 * Idempotent : n'ajoute que ce qui manque. Sans objet sous SQLite.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::getConnection()->getDriverName() === 'sqlite') {
            return;
        }

        $this->repairPlanningAffectations();
        $this->repairSampleReceptionCancellations();
    }

    public function down(): void
    {
        // Rattrapage sans retour : les objets ajoutés font partie du schéma attendu.
    }

    private function repairPlanningAffectations(): void
    {
        $table = 'bc_ligne_planning_affectations';
        if (! Schema::hasTable($table) || ! Schema::hasTable('bons_commande_lignes')) {
            return;
        }

        if (! Schema::hasIndex($table, ['date_debut', 'date_fin'])) {
            Schema::table($table, fn (Blueprint $t) => $t->index(['date_debut', 'date_fin']));
        }

        $existing = array_map(
            fn (array $fk) => implode(',', $fk['columns']),
            Schema::getForeignKeys($table),
        );
        $wanted = [
            'bon_commande_ligne_id' => ['bons_commande_lignes', 'cascade'],
            'user_id' => ['users', 'cascade'],
            'created_by' => ['users', 'set null'],
        ];

        foreach ($wanted as $column => [$references, $onDelete]) {
            if (in_array($column, $existing, true)) {
                continue;
            }
            try {
                Schema::table($table, function (Blueprint $t) use ($column, $references, $onDelete) {
                    $t->foreign($column)->references('id')->on($references)->onDelete($onDelete);
                });
            } catch (Throwable $e) {
                // Des lignes orphelines empêchent la contrainte : ne pas bloquer le déploiement, signaler.
                Log::warning("Clé étrangère {$table}.{$column} non posée : {$e->getMessage()}");
            }
        }

        if (! Schema::hasIndex($table, ['user_id'])) {
            Schema::table($table, fn (Blueprint $t) => $t->index('user_id'));
        }
    }

    private function repairSampleReceptionCancellations(): void
    {
        $table = 'sample_reception_cancellations';
        if (! Schema::hasTable($table) || Schema::hasIndex($table, ['bon_commande_ligne_id', 'reception_index'])) {
            return;
        }

        Schema::table($table, fn (Blueprint $t) => $t->index(['bon_commande_ligne_id', 'reception_index'], 'src_bcl_reception_idx'));
    }
};
