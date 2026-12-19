<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Contrôle de béton — lot B : commentaires automatiques (paramétrables), lieux de prélèvement, commentaires générés par PV. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('beton_commentaires', function (Blueprint $table) {
            $table->id();
            $table->string('code', 60)->unique();
            $table->text('libelle');
            $table->string('type_controle', 10)->index();
            $table->string('classe_beton', 40)->nullable();
            $table->unsignedInteger('age_valeur')->default(0);
            $table->string('age_unite', 1)->default('J');
            $table->decimal('valeur_min', 8, 2)->default(0);
            $table->decimal('valeur_max', 8, 2)->default(0);
            $table->string('position', 20)->nullable();
            $table->boolean('actif')->default(true);
            $table->timestamps();
        });

        Schema::create('beton_lieux', function (Blueprint $table) {
            $table->id();
            $table->string('libelle', 160)->unique();
            $table->boolean('actif')->default(true);
            $table->timestamps();
        });

        Schema::create('beton_pv_commentaires', function (Blueprint $table) {
            $table->id();
            $table->foreignId('beton_pv_id')->constrained('beton_pvs')->cascadeOnDelete();
            $table->unsignedInteger('age_valeur');
            $table->string('age_unite', 1)->default('J');
            $table->foreignId('beton_commentaire_id')->nullable()->constrained('beton_commentaires')->nullOnDelete();
            $table->decimal('resistance_moyenne', 8, 2)->nullable();
            $table->text('texte')->nullable();
            $table->timestamps();
            $table->unique(['beton_pv_id', 'age_valeur', 'age_unite'], 'beton_pv_commentaires_age_unique');
        });

        // Reprise des commentaires et des lieux de l'application actuelle (fichiers fournis par le client).
        $now = now();
        $commentaires = json_decode((string) file_get_contents(database_path('data/beton_commentaires.json')), true) ?: [];
        foreach (array_chunk($commentaires, 50) as $chunk) {
            DB::table('beton_commentaires')->insert(array_map(fn (array $c) => $c + ['actif' => true, 'created_at' => $now, 'updated_at' => $now], $chunk));
        }
        $lieux = json_decode((string) file_get_contents(database_path('data/beton_lieux.json')), true) ?: [];
        foreach (array_chunk($lieux, 100) as $chunk) {
            DB::table('beton_lieux')->insert(array_map(fn (string $l) => ['libelle' => $l, 'actif' => true, 'created_at' => $now, 'updated_at' => $now], $chunk));
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('beton_pv_commentaires');
        Schema::dropIfExists('beton_lieux');
        Schema::dropIfExists('beton_commentaires');
    }
};
