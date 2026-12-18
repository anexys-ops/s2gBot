<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Module Facturation (lot 2) : suivi des attachements (ex-BLC).
 * - statut d'attachement (en_cours / envoye / valide / cloture), distinct du statut BL (stock) ;
 * - agent chargé du suivi ;
 * - historique des modifications.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bons_livraison', function (Blueprint $table) {
            if (! Schema::hasColumn('bons_livraison', 'attachement_statut')) {
                $table->string('attachement_statut', 20)->default('en_cours')->after('statut');
            }
            if (! Schema::hasColumn('bons_livraison', 'agent_id')) {
                $table->foreignId('agent_id')->nullable()->after('created_by')->constrained('users')->nullOnDelete();
            }
        });

        // Reprise : brouillon → en cours, livré → envoyé, signé → validé.
        DB::table('bons_livraison')->where('statut', 'livre')->update(['attachement_statut' => 'envoye']);
        DB::table('bons_livraison')->where('statut', 'signe')->update(['attachement_statut' => 'valide']);

        if (! Schema::hasTable('attachement_historiques')) {
            Schema::create('attachement_historiques', function (Blueprint $table) {
                $table->id();
                $table->foreignId('bon_livraison_id')->constrained('bons_livraison')->cascadeOnDelete();
                $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('action', 40);
                $table->text('description');
                $table->text('commentaire')->nullable();
                $table->json('details')->nullable();
                $table->timestamp('created_at')->useCurrent();
                $table->index(['bon_livraison_id', 'created_at']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('attachement_historiques');
        Schema::table('bons_livraison', function (Blueprint $table) {
            if (Schema::hasColumn('bons_livraison', 'agent_id')) {
                $table->dropConstrainedForeignId('agent_id');
            }
            if (Schema::hasColumn('bons_livraison', 'attachement_statut')) {
                $table->dropColumn('attachement_statut');
            }
        });
    }
};
