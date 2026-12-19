<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Module « Contrôle de béton » (lot A) : PV de prélèvement et éprouvettes. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('beton_pvs', function (Blueprint $table) {
            $table->id();
            $table->string('numero_pv', 60)->unique();
            $table->string('reference_labo', 60)->nullable()->index();
            $table->string('type_essai', 20)->default('compression')->index();
            $table->string('type_prelevement', 60)->nullable();
            $table->foreignId('client_id')->nullable()->constrained('clients')->nullOnDelete();
            $table->foreignId('site_id')->nullable()->constrained('sites')->nullOnDelete();
            $table->foreignId('dossier_id')->nullable()->constrained('dossiers')->nullOnDelete();
            $table->foreignId('bon_commande_id')->nullable()->constrained('bons_commande')->nullOnDelete();
            $table->foreignId('lab_centre_group_id')->nullable()->constrained('lab_centre_groups')->nullOnDelete();
            $table->foreignId('technicien_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('entreprise', 160)->nullable();
            $table->string('classe_beton', 40)->nullable();
            $table->string('dimension_nominale', 40)->nullable();
            $table->date('date_prelevement')->index();
            $table->string('heure_coulage', 5)->nullable();
            $table->date('date_reception')->nullable()->index();
            $table->string('lieu', 255)->nullable();
            $table->string('immeuble', 160)->nullable();
            $table->decimal('temperature_beton', 5, 1)->nullable();
            $table->decimal('temperature_ambiante', 5, 1)->nullable();
            $table->decimal('affaissement', 6, 1)->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('beton_eprouvettes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('beton_pv_id')->constrained('beton_pvs')->cascadeOnDelete();
            $table->unsignedSmallInteger('ordre');
            $table->string('numero', 70)->index();
            $table->unsignedSmallInteger('age_valeur');
            $table->string('age_unite', 1)->default('J');
            $table->date('date_essai')->index();
            $table->string('statut', 12)->default('en_attente')->index();
            foreach (['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'moyen_diametre', 'moyen_hauteur'] as $col) {
                $table->decimal($col, 9, 2)->nullable();
            }
            $table->decimal('masse', 10, 3)->nullable();
            $table->decimal('charge', 10, 3)->nullable();
            $table->integer('masse_volumique')->nullable();
            $table->decimal('resistance', 9, 2)->nullable();
            $table->string('etat_surface', 40)->nullable();
            $table->string('type_rupture', 40)->nullable();
            $table->string('etat_humidite', 60)->nullable();
            $table->date('date_ecrasement')->nullable();
            $table->foreignId('saisi_par')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('valide_par')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('valide_at')->nullable();
            $table->timestamps();
            $table->unique(['beton_pv_id', 'ordre']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('beton_eprouvettes');
        Schema::dropIfExists('beton_pvs');
    }
};
