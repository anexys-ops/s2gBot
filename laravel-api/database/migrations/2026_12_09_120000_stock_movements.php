<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stock des produits (offres commerciales suivies en stock) : lien ligne de BC → produit
 * et journal des mouvements (sorties à la validation des BL, entrées et sorties manuelles).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bons_commande_lignes', function (Blueprint $table) {
            if (! Schema::hasColumn('bons_commande_lignes', 'commercial_offering_id')) {
                $table->foreignId('commercial_offering_id')->nullable()->after('ref_article_id')
                    ->constrained('commercial_offerings')->nullOnDelete();
            }
        });

        Schema::create('stock_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('commercial_offering_id')->constrained('commercial_offerings')->cascadeOnDelete();
            $table->string('kind', 24); // sortie_bl | entree | sortie | ajustement
            $table->decimal('quantity', 12, 3); // signée : négative pour une sortie
            $table->decimal('stock_after', 12, 3);
            $table->foreignId('bon_livraison_ligne_id')->nullable()->unique()->constrained('bons_livraison_lignes')->nullOnDelete();
            $table->string('notes', 500)->nullable();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['commercial_offering_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_movements');
        Schema::table('bons_commande_lignes', function (Blueprint $table) {
            if (Schema::hasColumn('bons_commande_lignes', 'commercial_offering_id')) {
                $table->dropConstrainedForeignId('commercial_offering_id');
            }
        });
    }
};
