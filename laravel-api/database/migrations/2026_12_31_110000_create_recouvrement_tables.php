<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Facturation / Recouvrement / Règlement : suivi des factures, encaissements répartis sur plusieurs factures, banques et RIB. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('invoices', function (Blueprint $table) {
            $table->date('date_envoi')->nullable();
            $table->date('date_accuse')->nullable();
            $table->foreignId('agent_suivi_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('charge_recouvrement_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('rib', 120)->nullable();
            $table->string('modalites_paiement', 160)->nullable();
            $table->string('transmis_par', 120)->nullable();
            $table->string('adresse_facturation_libre', 500)->nullable();
        });

        Schema::create('encaissements', function (Blueprint $table) {
            $table->id();
            $table->string('numero', 40)->unique();
            $table->foreignId('client_id')->constrained('clients')->cascadeOnDelete();
            $table->date('date_reglement')->index();
            $table->date('date_echeance')->nullable();
            $table->string('reference', 120)->nullable();
            $table->string('mode', 20);
            $table->string('banque', 120)->nullable();
            $table->string('rib', 120)->nullable();
            $table->string('beneficiaire', 160)->nullable();
            $table->decimal('montant', 14, 2);
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::table('reglements', function (Blueprint $table) {
            $table->foreignId('encaissement_id')->nullable()->constrained('encaissements')->cascadeOnDelete();
        });

        Schema::create('recouvrement_listes', function (Blueprint $table) {
            $table->id();
            $table->string('type', 10)->index();
            $table->string('libelle', 160);
            $table->boolean('actif')->default(true);
            $table->timestamps();
            $table->unique(['type', 'libelle']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('recouvrement_listes');
        Schema::table('reglements', fn (Blueprint $table) => $table->dropConstrainedForeignId('encaissement_id'));
        Schema::dropIfExists('encaissements');
        Schema::table('invoices', function (Blueprint $table) {
            $table->dropConstrainedForeignId('agent_suivi_id');
            $table->dropConstrainedForeignId('charge_recouvrement_id');
            $table->dropColumn(['date_envoi', 'date_accuse', 'rib', 'modalites_paiement', 'transmis_par', 'adresse_facturation_libre']);
        });
    }
};
