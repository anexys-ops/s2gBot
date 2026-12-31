<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Module « Essai de compactage » : PV rattaché à un Proctor de référence, points contrôlés, commentaires, circuit. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('compactage_commentaires', function (Blueprint $table) {
            $table->id();
            $table->string('code', 20)->unique();
            $table->string('libelle', 500);
            $table->boolean('actif')->default(true);
            $table->timestamps();
        });

        Schema::create('compactage_pvs', function (Blueprint $table) {
            $table->id();
            $table->string('numero_pv', 60)->unique();
            $table->string('reference_labo', 60)->nullable()->index();
            $table->date('date_prelevement')->index();
            $table->date('date_emission')->nullable();
            $table->string('situation', 500);
            $table->foreignId('client_id')->nullable()->constrained('clients')->nullOnDelete();
            $table->foreignId('site_id')->nullable()->constrained('sites')->nullOnDelete();
            $table->foreignId('dossier_id')->nullable()->constrained('dossiers')->nullOnDelete();
            $table->string('entreprise', 160)->nullable();
            $table->foreignId('technicien_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('lab_centre_group_id')->nullable()->constrained('lab_centre_groups')->nullOnDelete();
            // Proctor de référence : lien, et copie des valeurs reprises pour les calculs.
            $table->foreignId('proctor_pv_id')->nullable()->constrained('proctor_pvs')->nullOnDelete();
            $table->string('proctor_reference', 60)->nullable();
            $table->string('proctor_sigle', 5)->nullable();
            $table->string('proctor_norme', 20)->nullable();
            $table->decimal('proctor_masse_volumique', 8, 3)->nullable();
            $table->decimal('proctor_teneur_eau', 8, 2)->nullable();
            $table->foreignId('compactage_commentaire_id')->nullable()->constrained('compactage_commentaires')->nullOnDelete();
            $table->json('points_commentaire')->nullable();
            $table->text('commentaire')->nullable();
            $table->boolean('commentaire_manuel')->default(false);
            // Le PV devient un rapport (statut du circuit) dès que tous ses points sont calculés.
            $table->boolean('complet')->default(false)->index();
            $table->string('statut', 20)->nullable()->index();
            $table->timestamp('cloture_at')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('compactage_points', function (Blueprint $table) {
            $table->id();
            $table->foreignId('compactage_pv_id')->constrained('compactage_pvs')->cascadeOnDelete();
            $table->unsignedSmallInteger('ordre');
            $table->string('numero', 10);
            $table->string('point_implantation', 160)->nullable();
            $table->string('implantation', 255)->nullable();
            $table->string('nature', 160)->nullable();
            $table->json('mesures')->nullable();
            $table->decimal('teneur_eau', 8, 2)->nullable();
            $table->decimal('masse_volumique_humide', 8, 3)->nullable();
            $table->decimal('masse_volumique_seche', 8, 3)->nullable();
            $table->decimal('indice_compactage', 8, 2)->nullable();
            $table->timestamps();
            $table->unique(['compactage_pv_id', 'ordre']);
        });

        Schema::create('compactage_historiques', function (Blueprint $table) {
            $table->id();
            $table->foreignId('compactage_pv_id')->constrained('compactage_pvs')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 30);
            $table->string('de', 20)->nullable();
            $table->string('vers', 20)->nullable();
            $table->text('detail')->nullable();
            $table->timestamp('created_at')->nullable();
        });

        $now = now();
        foreach ([
            ['CC1', 'Les résultats des essais effectués sur les échantillons prélevés s’avèrent concluants.'],
            ['CC2', 'Les résultats des essais effectués sur les échantillons prélevés sont conformes aux exigences de CPS du projet.'],
            ['CC3', 'Les résultats des essais effectués sur les échantillons prélevés témoignent d’un mauvais compactage.'],
            ['CC4', 'Les résultats des essais effectués sur les échantillons prélevés sont insuffisants.'],
            ['CC5', 'Mise à part les zones de prélèvements, nous recommandons la reprise des travaux de compactage.'],
            ['CC6', 'Mise à part les zones de prélèvements, ces résultats témoignent d’un bon compactage.'],
        ] as [$code, $libelle]) {
            DB::table('compactage_commentaires')->insert(['code' => $code, 'libelle' => $libelle, 'actif' => true, 'created_at' => $now, 'updated_at' => $now]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('compactage_historiques');
        Schema::dropIfExists('compactage_points');
        Schema::dropIfExists('compactage_pvs');
        Schema::dropIfExists('compactage_commentaires');
    }
};
