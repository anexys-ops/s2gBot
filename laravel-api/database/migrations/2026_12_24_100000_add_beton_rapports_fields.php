<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Contrôle de béton — lots C et D : informations du rapport sur le PV, émission du rapport par âge. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('beton_pvs', function (Blueprint $table) {
            $table->json('rapport_infos')->nullable();
        });
        Schema::table('beton_pv_commentaires', function (Blueprint $table) {
            $table->boolean('texte_manuel')->default(false);
            $table->date('date_emission')->nullable();
            $table->timestamp('emis_at')->nullable();
            $table->foreignId('emis_par')->nullable()->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('beton_pv_commentaires', function (Blueprint $table) {
            $table->dropConstrainedForeignId('emis_par');
            $table->dropColumn(['texte_manuel', 'date_emission', 'emis_at']);
        });
        Schema::table('beton_pvs', function (Blueprint $table) {
            $table->dropColumn('rapport_infos');
        });
    }
};
