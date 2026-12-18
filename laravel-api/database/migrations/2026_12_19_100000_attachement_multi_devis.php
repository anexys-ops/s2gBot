<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Module Facturation (lot 1) : un attachement (ex-BLC) peut regrouper plusieurs devis / bons de
 * commande d'un même client et chantier. Chaque ligne porte donc son propre bon de commande.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('bons_livraison_lignes', 'bon_commande_id')) {
            Schema::table('bons_livraison_lignes', function (Blueprint $table) {
                $table->foreignId('bon_commande_id')->nullable()->after('bon_livraison_id')
                    ->constrained('bons_commande')->nullOnDelete();
            });
        }

        // Lignes existantes : bon de commande du BL.
        $pairs = DB::table('bons_livraison')->whereNotNull('bon_commande_id')->pluck('bon_commande_id', 'id');
        foreach ($pairs as $blId => $bcId) {
            DB::table('bons_livraison_lignes')
                ->where('bon_livraison_id', $blId)
                ->whereNull('bon_commande_id')
                ->update(['bon_commande_id' => $bcId]);
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('bons_livraison_lignes', 'bon_commande_id')) {
            Schema::table('bons_livraison_lignes', function (Blueprint $table) {
                $table->dropConstrainedForeignId('bon_commande_id');
            });
        }
    }
};
