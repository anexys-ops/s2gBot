<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Contrôle de béton — retours V12 : champs du PV, tables de référence, réception validée, circuit des rapports. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('beton_pvs', function (Blueprint $table) {
            $table->string('classe_beton_rapport', 60)->nullable()->after('classe_beton');
            $table->boolean('antidate')->default(false)->after('type_essai');
            $table->string('nature_controle', 20)->default('prelevement')->after('type_prelevement');
            $table->string('type_beton', 20)->default('compose')->after('nature_controle');
            $table->json('composition')->nullable();
            $table->unsignedSmallInteger('nombre_st')->nullable();
            $table->json('affaissements')->nullable();
            $table->string('affaissement_type', 15)->default('reel');
            $table->json('imputations')->nullable();
            $table->timestamp('reception_validee_at')->nullable()->index();
            $table->foreignId('reception_validee_par')->nullable()->constrained('users')->nullOnDelete();
        });

        Schema::create('beton_referentiels', function (Blueprint $table) {
            $table->id();
            $table->string('type', 20)->index();
            $table->string('libelle', 160);
            $table->boolean('actif')->default(true);
            $table->timestamps();
            $table->unique(['type', 'libelle']);
        });

        Schema::table('beton_pv_commentaires', function (Blueprint $table) {
            $table->string('statut', 2)->default('01')->index();
            $table->boolean('annexe')->default(false);
        });

        Schema::create('beton_rapport_historiques', function (Blueprint $table) {
            $table->id();
            $table->foreignId('beton_pv_commentaire_id')->constrained('beton_pv_commentaires')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 30);
            $table->string('de', 2)->nullable();
            $table->string('vers', 2)->nullable();
            $table->text('detail')->nullable();
            $table->timestamp('created_at')->nullable();
        });

        $now = now();
        foreach (['160*320', '150*300', '100*200', '200*400'] as $d) {
            DB::table('beton_referentiels')->insert(['type' => 'dimension', 'libelle' => $d, 'actif' => true, 'created_at' => $now, 'updated_at' => $now]);
        }
        // Les rapports déjà émis sont au bout du circuit ; un PV existant garde son lieu / immeuble comme première imputation.
        DB::table('beton_pv_commentaires')->whereNotNull('emis_at')->update(['statut' => '30']);
        foreach (DB::table('beton_pvs')->get(['id', 'lieu', 'immeuble', 'classe_beton']) as $pv) {
            DB::table('beton_pvs')->where('id', $pv->id)->update([
                'classe_beton_rapport' => $pv->classe_beton,
                'imputations' => $pv->immeuble ? json_encode([['lieu' => (string) $pv->lieu, 'immeuble' => (string) $pv->immeuble]]) : null,
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('beton_rapport_historiques');
        Schema::table('beton_pv_commentaires', fn (Blueprint $table) => $table->dropColumn(['statut', 'annexe']));
        Schema::dropIfExists('beton_referentiels');
        Schema::table('beton_pvs', function (Blueprint $table) {
            $table->dropConstrainedForeignId('reception_validee_par');
            $table->dropColumn(['classe_beton_rapport', 'antidate', 'nature_controle', 'type_beton', 'composition', 'nombre_st', 'affaissements', 'affaissement_type', 'imputations', 'reception_validee_at']);
        });
    }
};
