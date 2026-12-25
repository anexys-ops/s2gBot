<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Module « Essai Proctor » : PV (NF P 94-093 ou EN 13286-2), échantillons mesurés, résultats réutilisables par le compactage. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('proctor_pvs', function (Blueprint $table) {
            $table->id();
            $table->string('reference_labo', 60)->nullable()->unique();
            $table->string('reference_rapport', 80)->nullable();
            $table->string('norme', 20)->default('nf_p94_093')->index();
            $table->string('type_proctor', 10)->default('modifie');
            $table->foreignId('client_id')->nullable()->constrained('clients')->nullOnDelete();
            $table->foreignId('site_id')->nullable()->constrained('sites')->nullOnDelete();
            $table->foreignId('dossier_id')->nullable()->constrained('dossiers')->nullOnDelete();
            $table->foreignId('lab_centre_group_id')->nullable()->constrained('lab_centre_groups')->nullOnDelete();
            $table->foreignId('technicien_id')->nullable()->constrained('users')->nullOnDelete();
            $table->date('date_prelevement')->nullable()->index();
            $table->string('lieu_prelevement', 255)->nullable();
            $table->date('date_reception')->nullable();
            $table->date('date_essai')->nullable()->index();
            $table->date('date_emission')->nullable();
            $table->string('profondeur', 60)->nullable();
            $table->string('nature_materiau', 160)->nullable();
            $table->string('couleur', 80)->nullable();
            $table->string('etat_reception', 160)->nullable();
            $table->string('preleve_par', 10)->default('s2g');
            $table->string('preleve_par_autre', 120)->nullable();
            $table->string('designation_materiau', 255)->nullable();
            $table->string('provenance', 255)->nullable();
            $table->string('destination', 255)->nullable();
            $table->json('refus')->nullable();
            $table->decimal('ps', 6, 3)->default(2.65);
            $table->string('dmax', 40)->nullable();
            $table->string('type_ps', 10)->nullable();
            $table->string('dame', 5)->nullable();
            $table->string('moule', 5)->nullable();
            $table->unsignedTinyInteger('courbe_type')->default(1);
            $table->text('commentaire')->nullable();
            $table->boolean('commentaire_manuel')->default(false);
            // Optimum retenu (calculé à partir des échantillons) : repris tel quel par l'essai de compactage.
            $table->decimal('masse_volumique_seche_max', 8, 3)->nullable();
            $table->decimal('teneur_eau_optimale', 8, 2)->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('proctor_echantillons', function (Blueprint $table) {
            $table->id();
            $table->foreignId('proctor_pv_id')->constrained('proctor_pvs')->cascadeOnDelete();
            $table->unsignedSmallInteger('ordre');
            $table->string('numero', 10);
            $table->json('mesures')->nullable();
            $table->decimal('masse_volumique_humide', 8, 3)->nullable();
            $table->decimal('masse_volumique_seche', 8, 3)->nullable();
            $table->decimal('teneur_eau', 8, 2)->nullable();
            $table->timestamps();
            $table->unique(['proctor_pv_id', 'ordre']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('proctor_echantillons');
        Schema::dropIfExists('proctor_pvs');
    }
};
